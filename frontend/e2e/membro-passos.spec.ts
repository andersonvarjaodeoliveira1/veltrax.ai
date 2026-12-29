import { test, expect, type Page } from "@playwright/test";
import { seed, signIn, skipTutorial } from "./helpers";

// Caminho do membro ao entrar: cada tela abre sem erro, sem tela de "deu errado" e sem erro grave no console.
const IGNORAR = [
  /Minified React error #(418|423|425)/, // hidratação com a tradução da página; conhecido
  /Download the React DevTools/,
  /datafa\.st|datafast/i,                 // medição externa
  /favicon|manifest|\.map\b/i,
  /Failed to load resource.*(401|403|404)/, // chamadas de API sem dado ainda; a tela trata
  /flow-status|clipgringa-flow/i,          // extensão ausente no teste
];
function ouvirErros(page: Page) {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !IGNORAR.some((re) => re.test(m.text()))) erros.push(`console: ${m.text().slice(0, 200)}`); });
  return erros;
}

const TELAS: Array<[string, string, RegExp]> = [
  ["Início", "/", /Novos cortes|Comece|Cortes/i],
  ["Biblioteca", "/list", /Biblioteca|corte/i],
  ["Pastas", "/folders", /Pasta/i],
  ["Vídeo orgânico", "/automacao", /orgânico|vídeo/i],
  ["Avatar influencer", "/influencer", /influencer|avatar/i],
  ["Conectar ao Flow", "/conectar-flow", /Flow|extens/i],
  ["Ofertas", "/ofertas", /Oferta/i],
  ["Juntar vídeos", "/juntar-videos", /Juntar|cena/i],
  ["Minhas APIs", "/minhas-apis", /API|chave|IA/i],
  ["Configurações", "/settings", /./],
];

test("membro percorre todas as telas sem erro", async ({ page }) => {
  test.setTimeout(240_000);
  const erros = ouvirErros(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  const problemas: string[] = [];
  for (const [nome, rota, marca] of TELAS) {
    const antes = erros.length;
    await page.goto(rota, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const corpo = await page.locator("body").innerText();
    if (/Esta área está sendo construída|Application error|deu errado|Something went wrong|Unhandled Runtime/i.test(corpo)) problemas.push(`${nome}: tela de erro/bloqueio`);
    if (!marca.test(corpo)) problemas.push(`${nome}: não achei a marca ${marca}`);
    if (erros.length > antes) problemas.push(`${nome}: ${erros.slice(antes).join(" | ")}`);
  }
  // o membro não entra no Admin nem na área Facebook (só administrador)
  for (const [nome, rota] of [["Admin", "/admin"], ["Facebook", "/facebook"], ["ClipSpy", "/clipspy"]] as const) {
    await page.goto(rota, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const corpo = await page.locator("body").innerText();
    const barrado = /senha|desbloquear|administrador|entrar|sendo construída/i.test(corpo);
    if (!barrado) problemas.push(`${nome}: membro não foi barrado`);
  }
  expect(problemas, problemas.join("\n")).toEqual([]);
});

test("membro vê o tutorial de 4 passos e consegue pular", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => { try { window.localStorage.removeItem("gv-setup-tutorial-done"); } catch {} });
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/");
  const dialog = page.getByTestId("setup-tutorial");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toContainText("passo 1 de 4");
  await dialog.getByRole("button", { name: "Próximo" }).click();
  await expect(dialog).toContainText("passo 2 de 4");
  await dialog.getByRole("button", { name: "Pular" }).click();
  await expect(dialog).toBeHidden();
  // pular guarda que já viu, então não reabre
  expect(await page.evaluate(() => window.localStorage.getItem("gv-setup-tutorial-done"))).toBe("1");
});

// Pedido do dono em 29/12: as ideias prontas do Avatar influencer ficavam numa galeria à parte, no fim da tela, com
// outra linha de filtros. Agora ficam dentro do passo 2 (tipo de vídeo) e seguem o tipo escolhido.
test("Avatar influencer: as ideias prontas ficam junto do tipo de vídeo e preenchem o texto", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/influencer", { waitUntil: "domcontentloaded" });
  const passo = page.getByTestId("home-niche");
  const ideias = passo.getByTestId("influencer-examples").getByRole("button", { name: /^Usar esta ideia/ });
  await expect(ideias).toHaveCount(10);
  await expect(page.getByRole("button", { name: "Recriar" })).toHaveCount(0);
  await expect(page.getByText("Conferindo a sua conta")).toHaveCount(0, { timeout: 30_000 });   // tela de abertura do avatar
  const foto = async (nome: string) => { if (!process.env.FOTO_INFLUENCER) return; await page.waitForTimeout(3000); await passo.evaluate((el) => el.scrollIntoView({ block: "start" })); await page.screenshot({ path: `/tmp/${nome}.png` }); };
  await foto("influencer-ideias");

  await passo.getByRole("group", { name: "Nicho (opcional)" }).getByRole("button", { name: /Shopee/ }).click();
  await expect(passo.getByText("Ideias prontas para Shopee:")).toBeVisible();
  await expect(ideias).toHaveCount(2);
  await ideias.first().click();
  await expect(page.getByLabel("Descreva a influencer")).toHaveValue(/22 anos/);
  await foto("influencer-ideias-shopee");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ideias.first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await foto("influencer-ideias-celular");
});
