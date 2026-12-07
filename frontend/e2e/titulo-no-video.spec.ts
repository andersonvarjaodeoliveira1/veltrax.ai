import { test, expect } from "@playwright/test";
import { seed, signIn, skipTutorial } from "./helpers";

// Pedido de um membro em 04/12: o título automático no início do vídeo não tinha como ser tirado.
test("o membro escolhe gerar os cortes sem o título automático no vídeo", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  await page.goto("/");

  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/api/tasks/create", async (route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "pedido de teste" }) });
  });

  const comTitulo = page.getByRole("button", { name: "Título no vídeo", exact: true });
  await expect(comTitulo).toHaveAttribute("aria-pressed", "true");
  await comTitulo.click();
  const semTitulo = page.getByRole("button", { name: "Sem título no vídeo", exact: true });
  await expect(semTitulo).toHaveAttribute("aria-pressed", "false");

  await page.getByPlaceholder(/YouTube/).fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].add_hook_title).toBe(false);

  // Voltando atrás, o pedido seguinte sai com título.
  await semTitulo.click();
  await expect(page.getByRole("button", { name: "Título no vídeo", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].add_hook_title).toBe(true);
});

test("no celular o botão do título cabe na tela sem rolar para o lado", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 740 });
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Título no vídeo", exact: true })).toBeVisible();
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(1);
});
