import path from "node:path";

import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { callApi, seed, signIn, skipTutorial } from "./helpers";

// Looks com IA (teste, 20/12): vitrine, fluxo em lote e galeria, só para o administrador.
// A extensão do Flow não existe no navegador de teste: o envio para na mensagem de extensão, e o resultado entra pelo banco,
// como a extensão deixaria ao terminar.
const prisma = new PrismaClient();
const PHOTO = path.join(process.cwd(), "public", "influencers", "presets", "p-camila.jpg");

async function cleanUp() {
  for (const table of ["look_runs", "look_products"]) await prisma.$executeRawUnsafe(`DELETE FROM ${table}`);
  await prisma.$executeRawUnsafe("DELETE FROM flow_videos WHERE package LIKE 'Look %'");
}
test.beforeAll(cleanUp);
test.afterAll(async () => { await cleanUp(); await prisma.$disconnect(); });

test("membro comum não vê a tela em teste nem passa pela API", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/looks");
  await expect(page.getByTestId("looks-closed")).toContainText("por enquanto só o administrador usa");
  await expect(page.getByRole("link", { name: /Looks com IA/ })).toHaveCount(0);
  const refused = await callApi(page, "POST", "/api/looks/runs", { product_id: "x", poses: ["Giro"] });
  expect(refused.status).toBe(403);
});

test("administrador: guarda o produto na vitrine, monta o fluxo, e a galeria marca o que foi postado", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/looks");
  const studio = page.getByTestId("looks-studio");
  await expect(studio).toBeVisible();
  await expect(page.getByRole("heading", { name: "Looks com IA (teste)" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Looks com IA/ }).first()).toBeVisible();

  // Vitrine
  await studio.getByRole("tab", { name: /Vitrine/ }).click();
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
  await studio.getByRole("tab", { name: "Prompts" }).click();
  await expect(studio.getByTestId("looks-pose")).toHaveCount(8);
  await studio.getByTestId("looks-pose").filter({ hasText: "Caminhada até a câmera" }).getByRole("button", { name: "Usar no fluxo" }).click();
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-prompts.png", fullPage: true });

  // Fluxo
  await studio.getByRole("tab", { name: "Fluxo" }).click();
  const flow = studio.getByTestId("looks-flow");
  await expect(flow.getByRole("button", { name: "Enviar ao Flow" })).toBeDisabled();
  await flow.getByLabel("Influencer", { exact: true }).selectOption({ label: "Camila" });
  await flow.getByRole("button", { name: "Usar Conjunto rosa de alcinha" }).click();
  await expect(flow.getByTestId("looks-summary")).toContainText("1 produto com 3 poses: 3 vídeos");
  if (process.env.FOTO_LOOKS) await page.screenshot({ path: "/tmp/looks-fluxo.png", fullPage: true });
  await flow.getByRole("button", { name: "Enviar ao Flow" }).click();
  const row = flow.getByTestId("looks-queue-item");
  await expect(row.getByText("Parou")).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText(/Não encontrei a extensão do Flow neste navegador/)).toBeVisible();

  // O envio ficou registrado com o nome do pacote; o resultado chega com esse nome (aqui, pelo banco).
  const runs = await prisma.$queryRawUnsafe<{ user_id: string; package: string; influencer: string; poses: string }[]>("SELECT user_id, package, influencer, poses FROM look_runs");
  expect(runs).toHaveLength(1);
  expect(runs[0].package).toMatch(/^Look [0-9a-f]{8} Conjunto rosa de alcinha com Camila$/);
  expect(JSON.parse(runs[0].poses)).toEqual(["Selfie no espelho com zoom", "Giro completo", "Caminhada até a câmera"]);
  await prisma.$executeRawUnsafe(
    `INSERT INTO flow_videos (id, user_id, package, file, path, size) VALUES ('0c0ffee0-0000-4000-8000-00000000e2e1', '${runs[0].user_id}', '${runs[0].package}', 'Look_e2e_01_giro.jpg', '${PHOTO}', 4096)`);

  // Galeria
  await studio.getByRole("tab", { name: /Galeria/ }).click();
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

  if (process.env.FOTO_LOOKS) {
    await studio.getByRole("tab", { name: "Fluxo" }).click();
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/looks-celular.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
