import { expect, test } from "@playwright/test";

import { seed, signIn, skipTutorial } from "./helpers";

// Aba Rádio: o membro abre pelo menu, a lista de estações aparece e o player
// responde ao clique sem quebrar a tela. O áudio em si depende da caixa de som
// da máquina, então aqui só se confere que o pedido de tocar foi disparado.

test("o membro abre a aba Rádio e vê as estações", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);

  // Abre pelo menu, como o membro faz (não digitando o endereço).
  await page.goto("/");
  await page.getByRole("link", { name: "Rádio" }).first().click();
  await expect(page).toHaveURL(/\/radio$/);
  // O título aparece uma vez só (cabeçalho da página, não do componente).
  await expect(page.getByRole("heading", { name: "Rádio", level: 1 })).toHaveCount(1);

  // A curadoria aparece mesmo sem busca.
  await expect(page.getByText("SomaFM Groove Salad")).toBeVisible();

  // O espectro em braille é desenhado (faixa Unicode 0x2800–0x28FF).
  const viz = page.locator("pre").first();
  await expect(viz).toBeVisible();
  await expect(viz).toContainText(/[\u2800-\u28FF]/);
});

test("a busca de estação usa o diretório do servidor", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);

  await page.goto("/radio");
  const busca = page.getByLabel("Buscar estação");
  await busca.fill("jazz");
  await busca.press("Enter");

  // O pedido sai para a rota do ClipGringa, não para um serviço de fora.
  const resposta = await page.waitForResponse((r) => r.url().includes("/api/radio?q=jazz"));
  expect(resposta.status()).toBe(200);
  await expect(page.getByRole("listbox", { name: "Estações de rádio" })).toBeVisible();
});

test("o player não desmonta a tela quando o navegador barra o áudio", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTutorial(page);
  // Alguns navegadores barram o som antes de um clique: o botão precisa continuar lá.
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function blocked() {
      void original;
      return Promise.reject(new DOMException("bloqueado no teste", "NotAllowedError"));
    };
  });
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/radio");
  await expect(page.getByText("SomaFM Groove Salad")).toBeVisible();
  await page.getByRole("button", { name: "Tocar SomaFM Groove Salad" }).click();
  // A tela continua inteira e o botão de tocar segue disponível.
  await expect(page.getByRole("button", { name: "Tocar SomaFM Groove Salad" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rádio", level: 1 })).toHaveCount(1);
});
