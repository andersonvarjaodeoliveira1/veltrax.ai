import { test, expect } from "@playwright/test";
import { seed, signIn, skipTutorial } from "./helpers";

const COMUM = "https://turboscribe.ai/pt/downloader/youtube/video";
const HD = "https://app.ytsave.to/pt2/";

// Pedido do dono em 07/12: um membro avisou que o site de download indicado não baixa em HD.
// O menu passa a ter os dois sites; os dois abrem em outra aba.
test("o menu tem o site de download e o de download em HD", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  await page.goto("/");

  const comum = page.getByRole("link", { name: "Baixar vídeo", exact: true }).and(page.locator(":visible")).first();
  const hd = page.getByRole("link", { name: "Baixar vídeo em HD", exact: true }).and(page.locator(":visible")).first();
  await expect(comum).toHaveAttribute("href", COMUM);
  await expect(hd).toHaveAttribute("href", HD);
  for (const link of [comum, hd]) {
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
  }
});

test("no celular o link em HD aparece na barra de baixo e a página não rola para o lado", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 740 });
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  await page.goto("/");

  const hd = page.locator(`a[href="${HD}"]`).and(page.locator(":visible")).first();
  await expect(hd).toContainText("Baixar vídeo em HD");
  await expect(page.locator(`a[href="${COMUM}"]`).and(page.locator(":visible")).first()).toContainText("Baixar vídeo");
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(1);
});
