import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { callApi, seed, signIn, skipTutorial } from "./helpers";

// A API do YouTube não é chamada nos testes: os achados entram direto no banco, como a varredura diária deixaria.
const NICHE = "0b7f4c1e-0001-4a10-9c01-000000000001";
const prisma = new PrismaClient();

test.beforeAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM radar_finds");
  await prisma.$executeRawUnsafe("UPDATE radar_state SET audience = 'admin', last_sweep_at = NOW(), last_error = NULL");
  await prisma.$executeRawUnsafe(
    `INSERT INTO radar_finds (video_id, niche_id, title, channel_title, published_at, duration_seconds, views, likes, comments, subscribers, ratio) VALUES
      ('e2eaaa', '${NICHE}', 'Missão secreta que ninguém achou no mapa', 'Canal do Zé', NOW() - interval '3 days', 45, 150000, 900, 70, 5000, 30),
      ('e2ebbb', '${NICHE}', 'Testei o carro mais rápido do jogo', 'Lia Games', NOW() - interval '1 day', 58, 64000, 400, 31, 8000, 8)`,
  );
});

test.afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM radar_finds");
  await prisma.$executeRawUnsafe("UPDATE radar_state SET audience = 'admin', last_sweep_at = NULL");
  await prisma.$disconnect();
});

test("radar de formatos: o administrador vê, libera, e só então o membro vê", async ({ page }) => {
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/radar");
  await expect(page.getByText("O radar de formatos ainda não está liberado para a sua conta.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Radar de formatos/ })).toHaveCount(0);
  expect((await callApi(page, "POST", "/api/radar/audience", { audience: "members" })).status).toBe(403);

  await page.context().clearCookies();
  await signIn(page, seed.admin.email, seed.admin.password);
  await page.goto("/radar");
  const radar = page.getByTestId("format-radar");
  await expect(radar.getByTestId("radar-find")).toHaveCount(2);
  await expect(radar.getByText("30 vezes o tamanho do canal")).toBeVisible();
  await expect(radar.getByText("150 mil visualizações, canal Canal do Zé com 5 mil inscritos")).toBeVisible();
  await expect(radar.getByRole("link", { name: "Abrir no YouTube" }).first()).toHaveAttribute("href", "https://www.youtube.com/shorts/e2eaaa");
  await expect(radar.getByText(/visível só para você/)).toBeVisible();
  if (process.env.FOTO_RADAR) await page.screenshot({ path: "/tmp/radar-admin.png", fullPage: true });
  await radar.getByRole("button", { name: "Ajustar nichos" }).click();
  await expect(radar.getByText("GTA 6 (Brasil)").first()).toBeVisible();
  if (process.env.FOTO_RADAR) await page.screenshot({ path: "/tmp/radar-ajustes.png", fullPage: true });
  await radar.getByRole("button", { name: "Todos os membros" }).click();
  await expect(radar.getByText(/visível para todos os membros/)).toBeVisible();

  await page.context().clearCookies();
  await page.evaluate(() => window.sessionStorage.clear());
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/radar");
  await expect(page.getByTestId("radar-find")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Atualizar agora" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Guardar no ClipSpy" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Radar de formatos/ }).first()).toBeVisible();
  if (process.env.FOTO_RADAR) {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(600);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "/tmp/radar-celular.png" });
  }
});
