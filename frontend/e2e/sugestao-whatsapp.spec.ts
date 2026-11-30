import { expect, test } from "@playwright/test";

import { seed, signIn, skipTutorial } from "./helpers";

// A abertura automática fica desligada nos testes (NEXT_PUBLIC_SUGGESTION_POPUP=off); aqui o popup abre pelo evento.
test("popup de sugestões abre o WhatsApp do dono com o texto pronto", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/");
  await expect(page.getByTestId("robot-notice")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("cg-abrir-sugestao")));
  const popup = page.getByTestId("suggestion-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("button", { name: "Enviar pelo WhatsApp" })).toBeDisabled();
  await popup.getByLabel("O que podemos melhorar?").fill("Escolher o tamanho dos cortes");
  await popup.getByLabel("Alguma coisa está com problema?").fill("O corte ficou sem legenda");
  if (process.env.FOTO_SUGESTAO) await page.screenshot({ path: "/tmp/sugestao-app.png" });
  const link = popup.getByRole("link", { name: "Enviar pelo WhatsApp" });
  const href = new URL((await link.getAttribute("href")) ?? "");
  expect(href.origin + href.pathname).toBe("https://wa.me/5511913142143");
  expect(href.searchParams.get("text")).toBe(`Sugestão para o ClipGringa\n\nO que melhorar: Escolher o tamanho dos cortes\n\nO que está com problema: O corte ficou sem legenda\n\nConta: ${seed.regular.email}`);
  if (process.env.FOTO_SUGESTAO) {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: "/tmp/sugestao-celular.png" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await popup.getByRole("button", { name: "Agora não" }).click();
  await expect(popup).toBeHidden();
});
