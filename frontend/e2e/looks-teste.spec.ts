import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { callApi, seed, signIn, skipTutorial } from "./helpers";

// Looks com IA (teste, 20/12): vitrine, fluxo em lote e galeria, cada parte na sua página (21/12).
// Começa só com o administrador; ele libera para os membros na própria tela e fecha de novo.
// A extensão do Flow não existe no navegador de teste: o envio para na mensagem de extensão, e o resultado entra pelo banco,
// como a extensão deixaria ao terminar.
const prisma = new PrismaClient();
const PHOTO = path.join(process.cwd(), "public", "influencers", "presets", "p-camila.jpg");

async function cleanUp() {
  for (const table of ["look_runs", "look_products", "look_post_flows"]) await prisma.$executeRawUnsafe(`DELETE FROM ${table}`);
  await prisma.$executeRawUnsafe("DELETE FROM flow_videos WHERE package LIKE 'Look %'");
  await prisma.$executeRawUnsafe("UPDATE looks_state SET audience = 'admin' WHERE id = 1");
}
test.beforeAll(cleanUp);
test.afterAll(async () => { await cleanUp(); await prisma.$disconnect(); });

test("membro comum vê o Looks no menu, mas a tela só abre depois que o administrador libera", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  for (const address of ["/looks", "/looks/vitrine", "/looks/galeria"]) {
    await page.goto(address);
    await expect(page.getByTestId("looks-closed")).toContainText("por enquanto só o administrador usa");
  }
  const menu = page.getByRole("navigation", { name: "Navegação principal" });
  await expect(menu.getByText("Looks com IA")).toBeVisible();
  await expect(menu.getByRole("link", { name: "Vitrine", exact: true })).toHaveAttribute("href", "/looks/vitrine");
  const refused = await callApi(page, "POST", "/api/looks/runs", { product_id: "x", poses: ["Giro"] });
  expect(refused.status).toBe(403);
});

test("administrador: guarda o produto na vitrine, monta o fluxo, e a galeria marca o que foi postado", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks");
  const studio = page.getByTestId("looks-studio");
  await expect(studio).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Fluxo de looks (EM CONSTRUÇÃO)" })).toBeVisible();
  // No menu, o Looks é um grupo próprio com o selo de teste e uma página para cada parte.
  const menu = page.getByRole("navigation", { name: "Navegação principal" });
  await expect(menu.getByText("Looks com IA")).toBeVisible();
  await expect(menu.getByText("EM CONSTRUÇÃO", { exact: true }).first()).toBeVisible();
  for (const [name, href] of [["Fluxo", "/looks"], ["Vitrine", "/looks/vitrine"], ["Prompts", "/looks/prompts"], ["Galeria", "/looks/galeria"], ["Postagem", "/looks/postagem"]]) {
    await expect(menu.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  }
  await expect(menu.getByRole("link", { name: "Fluxo", exact: true })).toHaveAttribute("aria-current", "page");
  if (process.env.FOTO_LOOKS) {
    await page.setViewportSize({ width: 1280, height: 1250 });
    await page.screenshot({ path: "/tmp/looks-menu-admin.png" });
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // Vitrine
  await menu.getByRole("link", { name: "Vitrine", exact: true }).click();
  await expect(page).toHaveURL(/\/looks\/vitrine$/);
  await expect(page.getByRole("heading", { level: 1, name: "Vitrine de produtos (EM CONSTRUÇÃO)" })).toBeVisible();
  await studio.getByRole("button", { name: "Adicionar o primeiro produto" }).click();
  const form = studio.getByTestId("looks-product-form");
  await form.getByLabel("Foto do produto").setInputFiles(PHOTO);
  await form.getByLabel("Nome do produto").fill("Conjunto rosa de alcinha");
  await form.getByLabel("ID do produto na loja (opcional)").fill("1729384756012345");
  await form.getByLabel("Influencer que divulga (opcional)").fill("Camila");
  await form.getByLabel("Descrição da roupa (em inglês, vai no prompt)").fill("pink two-piece set, halter crop top and high-waist shorts");
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-vitrine-form.png", fullPage: true });
  await form.getByRole("button", { name: "Guardar na vitrine" }).click();
  const product = studio.getByTestId("looks-product");
  await expect(product).toHaveCount(1);
  await expect(product.getByText("ID 1729384756012345")).toBeVisible();
  await expect(product.locator("img")).toHaveJSProperty("complete", true);
  expect(await product.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-vitrine.png", fullPage: true });

  // Prompts: marcar uma pose a mais leva para o fluxo
  await menu.getByRole("link", { name: "Prompts", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Prompts de poses (EM CONSTRUÇÃO)" })).toBeVisible();
  await expect(studio.getByTestId("looks-pose")).toHaveCount(8);
  await studio.getByTestId("looks-pose").filter({ hasText: "Caminhada até a câmera" }).getByRole("button", { name: "Usar no fluxo" }).click();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-prompts.png", fullPage: true });

  // "Gerar look" na Vitrine abre o fluxo com o produto marcado; a influencer e as poses já estão escolhidas
  await menu.getByRole("link", { name: "Vitrine", exact: true }).click();
  await product.getByRole("button", { name: "Gerar look com Conjunto rosa de alcinha" }).click();
  await expect(page).toHaveURL(/\/looks$/);
  const flow = studio.getByTestId("looks-flow");
  await expect(flow.getByRole("button", { name: "Tirar Conjunto rosa de alcinha" })).toBeVisible();
  await expect(flow.getByRole("radio", { name: "Camila" })).toBeChecked();
  await expect(flow.getByTestId("looks-summary")).toContainText("1 produto com 3 poses: 3 vídeos");
  await expect(flow.getByRole("button", { name: "Enviar ao Flow" })).toBeEnabled();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-fluxo.png", fullPage: true });
  await flow.getByRole("button", { name: "Enviar ao Flow" }).click();
  const row = flow.getByTestId("looks-queue-item");
  await expect(row.getByText("Parou")).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText(/Não encontrei a extensão do Flow neste navegador/)).toBeVisible();
  await expect(row.getByRole("link", { name: "Conectar ao Flow" })).toHaveAttribute("href", "/conectar-flow");

  // O envio ficou registrado com o nome do pacote; o resultado chega com esse nome (aqui, pelo banco).
  const runs = await prisma.$queryRawUnsafe<{ user_id: string; package: string; influencer: string; poses: string }[]>("SELECT user_id, package, influencer, poses FROM look_runs");
  expect(runs).toHaveLength(1);
  expect(runs[0].package).toMatch(/^Look [0-9a-f]{8} Conjunto rosa de alcinha com Camila$/);
  expect(JSON.parse(runs[0].poses)).toEqual(["Selfie no espelho com zoom", "Giro completo", "Caminhada até a câmera"]);
  await prisma.$executeRawUnsafe(
    `INSERT INTO flow_videos (id, user_id, package, file, path, size) VALUES ('0c0ffee0-0000-4000-8000-00000000e2e1', '${runs[0].user_id}', '${runs[0].package}', 'Look_e2e_01_giro.jpg', '${PHOTO}', 4096)`);

  // Galeria: sair da página do fluxo não derruba a fila que ficou na tela
  await menu.getByRole("link", { name: "Galeria", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Galeria de looks (EM CONSTRUÇÃO)" })).toBeVisible();
  await expect(flow).toBeHidden();
  const gallery = studio.getByTestId("looks-gallery");
  await gallery.getByRole("button", { name: "Imagens" }).click();
  const result = gallery.getByTestId("looks-result");
  await expect(result).toHaveCount(1, { timeout: 20_000 });
  await expect(result.getByText("Não postado")).toBeVisible();
  await expect(result.getByText("Conjunto rosa de alcinha")).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-galeria.png", fullPage: true });
  await result.getByRole("button", { name: "Comparar" }).click();
  const compare = page.getByTestId("looks-compare");
  await expect(compare.getByAltText("Foto do produto Conjunto rosa de alcinha")).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-comparar.png" });
  await compare.getByRole("button", { name: "Aprovar" }).click();
  await expect(result.getByText(/aprovado/)).toBeVisible();
  await result.getByRole("button", { name: "Marcar como postado" }).click();
  await expect(result.getByText("Postado", { exact: true })).toBeVisible();
  await gallery.getByRole("button", { name: "Não postados" }).click();
  await expect(gallery.getByText("Nada com esse filtro. Troque a situação ou a influencer.")).toBeVisible();
  const saved = await prisma.$queryRawUnsafe<{ posted: boolean; review: string }[]>("SELECT posted_at IS NOT NULL AS posted, review FROM flow_videos WHERE id = '0c0ffee0-0000-4000-8000-00000000e2e1'");
  expect(saved[0]).toEqual({ posted: true, review: "approved" });

  await menu.getByRole("link", { name: "Fluxo", exact: true }).click();
  await expect(row.getByText("Parou")).toBeVisible();

  if (process.env.FOTO_LOOKS) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/looks-celular.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test("administrador libera para os membros: aparece no menu e na tela inicial deles, cada um com a sua vitrine", async ({ page, browser }) => {
  await skipTutorial(page);
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks/vitrine");
  const notice = page.getByTestId("looks-notice");
  await expect(notice).toContainText("Em construção, visível só para você.");
  await notice.getByRole("button", { name: "Todos os membros" }).click();
  await expect(page.getByTestId("looks-release-confirm")).toContainText("Liberar para todos os membros?");
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-liberar.png", fullPage: true });
  await notice.getByRole("button", { name: "Liberar para os membros" }).click();
  await expect(notice).toContainText("Em construção, liberada para todos os membros.");
  expect((await prisma.$queryRawUnsafe<{ audience: string }[]>("SELECT audience FROM looks_state WHERE id = 1"))[0].audience).toBe("members");

  const context = await browser.newContext();
  const member = await context.newPage();
  await skipTutorial(member);
  await signIn(member, seed.regular.email, seed.regular.password);
  await member.goto("/");
  const menu = member.getByRole("navigation", { name: "Navegação principal" });
  await expect(menu.getByText("Looks com IA")).toBeVisible();
  await expect(member.getByRole("link", { name: /Looks com IA \(EM CONSTRUÇÃO\)/ })).toHaveAttribute("href", "/looks");
  if (process.env.FOTO_LOOKS) { await member.setViewportSize({ width: 1280, height: 1100 }); await member.screenshot({ path: "/tmp/looks-membro-inicio.png" }); }
  await menu.getByRole("link", { name: "Vitrine", exact: true }).click();
  await expect(member.getByRole("heading", { level: 1, name: "Vitrine de produtos (EM CONSTRUÇÃO)" })).toBeVisible();
  await expect(member.getByTestId("looks-notice")).toContainText("Esta função está em construção.");
  await expect(member.getByTestId("looks-notice").getByRole("button", { name: "Todos os membros" })).toHaveCount(0);
  // A vitrine é de cada conta: o membro começa vazio, mesmo que o administrador já tenha produtos.
  await expect(member.getByRole("button", { name: "Adicionar o primeiro produto" })).toBeVisible();
  expect((await callApi(member, "POST", "/api/looks/audience", { audience: "admin" })).status).toBe(403);
  if (process.env.FOTO_LOOKS) await member.screenshot({ path: "/tmp/looks-membro-vitrine.png", fullPage: true });

  // Fechar de novo tira o acesso do membro na hora.
  await notice.getByRole("button", { name: "Só eu" }).click();
  await expect(notice).toContainText("Em construção, visível só para você.");
  await member.goto("/looks/vitrine");
  await expect(member.getByTestId("looks-closed")).toBeVisible();
  await context.close();
});

test("caminho curto: solta a foto no fluxo e envia, sem passar pela Vitrine nem preencher nada", async ({ page }) => {
  await cleanUp();
  await skipTutorial(page);
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks");
  const flow = page.getByTestId("looks-flow");
  await expect(flow.getByTestId("looks-summary")).toContainText("Adicione a foto de um produto para começar.");
  await expect(flow.getByRole("button", { name: "Enviar ao Flow" })).toBeDisabled();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-facil-vazio.png", fullPage: true });

  // Foto anexada por engano: o X do cartão apaga depois de confirmar, e ela some da tela e da vitrine.
  await flow.getByLabel("Fotos dos produtos").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(PHOTO) });
  await expect(flow.getByRole("button", { name: "Tirar Produto 1" })).toBeVisible();
  await flow.getByRole("button", { name: "Apagar a foto Produto 1" }).click();
  const ask = flow.getByRole("group", { name: "Apagar a foto Produto 1?" });
  await expect(ask.getByText("Apagar esta foto? Ela sai da Vitrine também.")).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-apagar-foto.png" });
  await ask.getByRole("button", { name: "Manter" }).click();
  await expect(flow.getByRole("button", { name: "Tirar Produto 1" })).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-foto-com-x.png" });
  await flow.getByRole("button", { name: "Apagar a foto Produto 1" }).click();
  await flow.getByRole("group", { name: "Apagar a foto Produto 1?" }).getByRole("button", { name: "Apagar", exact: true }).click();
  await expect(page.getByText("Foto apagada")).toBeVisible();
  await expect(flow.getByTestId("looks-pick")).toHaveCount(0);
  await expect(flow.getByTestId("looks-summary")).toContainText("Adicione a foto de um produto para começar.");
  expect(await prisma.$queryRawUnsafe<{ id: string }[]>("SELECT id FROM look_products WHERE deleted_at IS NULL")).toHaveLength(0);

  // Foto com nome de câmera: entra na vitrine como "Produto 1", já marcada.
  await flow.getByLabel("Fotos dos produtos").setInputFiles({ name: "IMG_2031.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(PHOTO) });
  await expect(flow.getByRole("button", { name: "Tirar Produto 1" })).toBeVisible();
  await expect(flow.getByRole("radio", { name: "Camila" })).toBeChecked();
  await expect(flow.getByTestId("looks-summary")).toContainText("1 produto com 2 poses: 2 vídeos");
  const send = flow.getByRole("button", { name: "Enviar ao Flow" });
  await expect(send).toBeEnabled();
  await expect(send).toBeInViewport(); // a barra de envio acompanha a rolagem: o botão está à mão sem descer a página
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-facil-pronto.png" });
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-facil-inteira.png", fullPage: true });

  // A influencer escolhida fica lembrada para a próxima vez.
  await flow.getByRole("radio", { name: "Bruna" }).click();
  await send.click();
  const row = flow.getByTestId("looks-queue-item");
  await expect(row.getByText("Parou")).toBeVisible({ timeout: 15_000 });
  const runs = await prisma.$queryRawUnsafe<{ package: string }[]>("SELECT package FROM look_runs");
  expect(runs).toHaveLength(1);
  expect(runs[0].package).toMatch(/^Look [0-9a-f]{8} Produto 1 com Bruna$/);
  // Voltando depois: a influencer está lembrada e o único produto da vitrine já vem marcado. É só enviar de novo.
  await page.reload();
  await expect(flow.getByRole("radio", { name: "Bruna" })).toBeChecked();
  await expect(flow.getByRole("button", { name: "Tirar Produto 1" })).toBeVisible();
  await expect(flow.getByRole("button", { name: "Enviar ao Flow" })).toBeEnabled();
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 1280);

  if (process.env.FOTO_LOOKS) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.screenshot({ path: "/tmp/looks-facil-celular.png", fullPage: true });
  }
});

// Corte simples e fluxo de postagem (29/12). O resultado entra pelo banco, como a extensão deixaria.
// Com CORTE_PELA_TELA=1 (Chrome de verdade, que toca MP4) o corte vai pela linha do tempo; com ffmpeg na máquina, pela API;
// sem ffmpeg (o e2e do CI), o corte entra pelo banco e o teste segue para a postagem. O corte em si é coberto pelo pytest.
test("administrador corta o pedaço ruim do vídeo e posta o lote pelo fluxo de postagem", async ({ page }) => {
  await cleanUp();
  let hasFfmpeg = true;
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { hasFfmpeg = false; }
  let source = PHOTO;
  if (hasFfmpeg) {
    source = path.resolve("test-results/looks-corte.mp4");
    fs.mkdirSync(path.dirname(source), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=24:duration=6", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=6",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", source]);
  }
  const users = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM users WHERE email = '${seed.admin.email}'`);
  const userId = users[0].id;
  const videoId = "0c0ffee0-0000-4000-8000-00000000c0de";
  await prisma.$executeRawUnsafe(`INSERT INTO look_products (id, user_id, name, code, path, size) VALUES ('0c0ffee0-0000-4000-8000-0000000000aa', '${userId}', 'Ventilador de mesa', '1735886902', '${PHOTO}', 4096)`);
  await prisma.$executeRawUnsafe(`INSERT INTO look_runs (id, user_id, product_id, influencer, package, poses) VALUES ('0c0ffee0-0000-4000-8000-0000000000bb', '${userId}', '0c0ffee0-0000-4000-8000-0000000000aa', 'Lari', 'Look e2ecorte Ventilador de mesa com Lari', '[]')`);
  await prisma.$executeRawUnsafe(`INSERT INTO flow_videos (id, user_id, package, file, path, size) VALUES ('${videoId}', '${userId}', 'Look e2ecorte Ventilador de mesa com Lari', 'Look_e2ecorte_V1.mp4', '${source}', ${fs.statSync(source).size})`);

  await skipTutorial(page);
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks/galeria");
  const gallery = page.getByTestId("looks-gallery");
  const results = gallery.getByTestId("looks-result");
  await expect(results).toHaveCount(1, { timeout: 20_000 });
  await results.getByRole("button", { name: "Cortar" }).click();
  const cutter = page.getByTestId("looks-cutter");
  await expect(cutter.getByRole("heading", { name: "Cortar vídeo" })).toBeVisible();
  if (process.env.CORTE_PELA_TELA && hasFfmpeg) {
    await expect(cutter.getByTestId("looks-cutter-clock")).toHaveText("00:00,0 / 6,0", { timeout: 20_000 });
    const line = cutter.getByRole("slider", { name: "Posição no vídeo" });
    await line.focus();
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
    await cutter.getByRole("button", { name: "Dividir aqui" }).click();
    await line.focus();
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
    await cutter.getByRole("button", { name: "Dividir aqui" }).click();
    await expect(cutter.getByTestId("looks-cutter-piece")).toHaveCount(3);
    if (process.env.FOTO_LOOKS) { await page.waitForTimeout(1500); await page.screenshot({ path: "/tmp/looks-corte.png" }); }
    await cutter.getByRole("button", { name: "Apagar pedaço" }).click();
    await expect(cutter.getByTestId("looks-cutter-clock")).toHaveText("00:04,0 / 4,0");
    await cutter.getByRole("button", { name: "Salvar corte" }).click();
    await expect(page.getByText("Corte salvo na galeria, ao lado do original")).toBeVisible({ timeout: 30_000 });
  } else {
    await cutter.getByRole("button", { name: "Cancelar" }).click();
    if (hasFfmpeg) {
      const cut = await callApi(page, "POST", `/api/looks/gallery/${videoId}/cut`, { keep: [[0, 4]] });
      expect(cut.status).toBe(200);
    } else {
      await prisma.$executeRawUnsafe(`INSERT INTO flow_videos (id, user_id, package, file, path, size, cut_from) VALUES ('0c0ffee0-0000-4000-8000-00000000c0df', '${userId}', 'Look e2ecorte Ventilador de mesa com Lari', 'Look_e2ecorte_V1_corte.mp4', '${PHOTO}', 4096, '${videoId}')`);
    }
    await page.reload();
  }
  await expect(results).toHaveCount(2, { timeout: 20_000 });
  await expect(gallery.getByText(/, cortado$/)).toBeVisible();
  const cuts = await prisma.$queryRawUnsafe<{ id: string; file: string; path: string }[]>(`SELECT id, file, path FROM flow_videos WHERE cut_from = '${videoId}' AND deleted_at IS NULL`);
  expect(cuts).toHaveLength(1);
  expect(cuts[0].file).toBe("Look_e2ecorte_V1_corte.mp4");
  if (hasFfmpeg) {
    // o servidor de teste guarda o caminho a partir da pasta dele
    const cutFile = [cuts[0].path, path.resolve("..", "backend", cuts[0].path), path.resolve("..", cuts[0].path)].find((file) => fs.existsSync(file)) ?? cuts[0].path;
    const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", cutFile]).toString().trim());
    expect(Math.abs(seconds - 4)).toBeLessThan(0.4);
  }

  // Fluxo de postagem: lote com o vídeo cortado, legenda e a fila para postar
  const menu = page.getByRole("navigation", { name: "Navegação principal" });
  await menu.getByRole("link", { name: "Postagem", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fluxos de postagem (EM CONSTRUÇÃO)" })).toBeVisible();
  await expect(page.getByText("Nenhum fluxo ainda")).toBeVisible();
  // com vídeos prontos na Galeria, o lote sai com um clique; aqui o teste monta à mão para conferir a escolha
  await expect(page.getByRole("button", { name: "Criar lote com 2 vídeos prontos" })).toBeVisible();
  await page.getByRole("button", { name: "Criar fluxo vazio" }).click();
  const editor = page.getByTestId("looks-post-editor");
  const picker = editor.getByTestId("looks-post-videos");
  await expect(picker.getByRole("button", { name: /^Pôr no lote/ })).toHaveCount(2);
  await picker.getByRole("button", { name: "Pôr no lote: Ventilador de mesa, Look_e2ecorte_V1_corte.mp4" }).click();
  await expect(editor.getByText("Pronto para postar")).toBeVisible();
  const steps = editor.getByRole("list", { name: "Etapas do fluxo" });
  await expect(steps.getByRole("button", { name: /Vídeos/ })).toContainText("1 vídeo");
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-postagem-videos.png", fullPage: true });
  await steps.getByRole("button", { name: /Conteúdo/ }).click();
  await editor.getByLabel("Legenda dos vídeos deste lote (com as hashtags)").fill("Esse ventilador salvou meu verão #tiktokshop");
  await editor.getByRole("button", { name: "Salvar legenda" }).click();
  await expect(steps.getByRole("button", { name: /Conteúdo/ })).toContainText("legenda pronta");

  await steps.getByRole("button", { name: /Publicação/ }).click();
  const queue = editor.getByTestId("looks-post-publish");
  await expect(queue.getByText("Vídeo 1 de 1")).toBeVisible();
  await expect(queue.getByRole("img", { name: "QR code para abrir este lote no celular" })).toBeVisible();
  await expect(queue.getByRole("button", { name: "Copiar ID do produto (1735886902)" })).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-postagem-fila.png", fullPage: true });

  // Levar para o celular: QR code ou cabo USB. Não há celular no teste: confere que o USB só é liberado nesta página
  // (quem chegou pelo menu recarrega no primeiro clique) e que fechar a janela de escolha vira uma orientação.
  const phone = queue.getByTestId("looks-phone");
  await phone.getByRole("button", { name: "Cabo USB" }).click();
  await expect(phone.getByText(/Só Android\./)).toBeVisible();
  if (await page.evaluate(() => "usb" in navigator)) {
    const allowed = () => page.evaluate(() => (document as unknown as { featurePolicy: { allowsFeature: (name: string) => boolean } }).featurePolicy.allowsFeature("usb"));
    expect(await allowed()).toBe(false);
    await phone.getByRole("button", { name: "Conectar o celular" }).click();
    await expect.poll(allowed, { timeout: 20_000 }).toBe(true);
    await expect(page.getByTestId("looks-phone-usb")).toBeVisible({ timeout: 20_000 });
    if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-postagem-cabo.png", fullPage: true });
    await page.evaluate(() => { (navigator as unknown as { usb: { requestDevice: () => Promise<never> } }).usb.requestDevice = () => Promise.reject(new DOMException("No device selected.", "NotFoundError")); });
    await phone.getByRole("button", { name: "Conectar o celular" }).click();
    await expect(phone.getByRole("alert")).toContainText("Nenhum celular escolhido.");
  } else {
    await expect(phone.getByText(/Este navegador não conversa com o cabo USB\./)).toBeVisible();
  }
  await phone.getByRole("button", { name: "QR code" }).click();
  await expect(queue.getByRole("img", { name: "QR code para abrir este lote no celular" })).toBeVisible();
  if (process.env.FOTO_LOOKS) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: "/tmp/looks-postagem-celular.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  // No celular, com o lote aberto, o cabeçalho e os links da página saem da frente: a fila fica no alto.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Páginas do Looks com IA" })).toBeHidden();
  await expect(queue.getByText("Vídeo 1 de 1")).toBeInViewport();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-postagem-celular-foco.png" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await queue.getByRole("button", { name: "Postei, próximo" }).click();
  await expect(editor.getByTestId("looks-post-done")).toContainText("1 de 1 vídeo marcado como postado.");
  const posted = await prisma.$queryRawUnsafe<{ posted: boolean }[]>(`SELECT posted_at IS NOT NULL AS posted FROM flow_videos WHERE id = '${cuts[0].id}'`);
  expect(posted[0].posted).toBe(true);

  await editor.getByRole("button", { name: "Voltar para os fluxos" }).click();
  const row = page.getByTestId("looks-post-flow");
  await expect(row).toHaveCount(1);
  await expect(row.getByText("Concluído, 1 de 1")).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-postagem-lista.png", fullPage: true });

  // o endereço do QR code abre o lote direto
  const flows = await prisma.$queryRawUnsafe<{ id: string }[]>("SELECT id FROM look_post_flows WHERE deleted_at IS NULL");
  await page.goto(`/looks/postagem?fluxo=${flows[0].id}`);
  await expect(page.getByTestId("looks-post-editor").getByLabel("Nome do fluxo")).toHaveValue("Fluxo de postagem 01");
});

// Passo a passo do Looks (29/12): abre sozinho na primeira visita e volta pelo botão "Como usar".
test("o passo a passo do Looks abre na primeira visita, leva à página do passo e reabre pelo botão", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("gv-setup-tutorial-done", "1");
      if (window.sessionStorage.getItem("guia-ja-limpo") !== "1") { window.localStorage.removeItem("cg-looks-guia-visto"); window.sessionStorage.setItem("guia-ja-limpo", "1"); }
    } catch { /* sem armazenamento */ }
  });
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks");
  const guide = page.getByTestId("looks-guide");
  await expect(guide.getByRole("heading", { name: "Como usar o Looks, passo 1 de 5" })).toBeVisible();
  await expect(guide.getByText("Solte a foto do produto")).toBeVisible();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-guia.png" });
  for (let i = 0; i < 3; i++) await guide.getByRole("button", { name: "Próximo" }).click();
  await expect(guide.getByText("Monte o lote de postagem")).toBeVisible();
  await guide.getByRole("button", { name: "Abrir a Postagem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fluxos de postagem (EM CONSTRUÇÃO)" })).toBeVisible();
  await expect(guide).toBeHidden();

  await page.reload();
  await expect(page.getByTestId("looks-posts")).toBeVisible();
  await expect(guide).toBeHidden();   // já foi visto: não abre de novo sozinho
  await page.getByRole("button", { name: "Como usar o Looks" }).click();
  await expect(guide.getByRole("heading", { name: "Como usar o Looks, passo 1 de 5" })).toBeVisible();
  await guide.getByRole("button", { name: "Pular" }).click();
  await expect(guide).toBeHidden();
});
