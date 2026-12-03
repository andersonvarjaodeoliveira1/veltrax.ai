import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { signInUnlockedAdmin, skipTutorial } from "./helpers";

// Um endereço público de mentira: o teste diz ao site de onde "veio" o pedido, como o Caddy faz em produção.
const BOT = "45.33.32.200";
const browser = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const from = (ip: string) => ({ headers: { "x-forwarded-for": ip, "user-agent": browser } });
const prisma = new PrismaClient();

test.beforeAll(async () => { await prisma.$executeRawUnsafe("DELETE FROM blocked_ips"); });
test.afterAll(async () => { await prisma.$executeRawUnsafe("DELETE FROM blocked_ips"); await prisma.$disconnect(); });

test("quem pede a isca sem conta tem o endereço bloqueado até o administrador liberar", async ({ page, request }) => {
  expect((await request.get("/sign-in", from(BOT))).status()).toBe(200);
  expect((await request.get("/api/interno/mapa-do-sistema.json", from(BOT))).status()).toBe(403);

  // O site guarda a lista por 1 s nos testes (30 s em produção).
  await expect.poll(async () => (await request.get("/sign-in", from(BOT))).status(), { timeout: 15_000 }).toBe(403);
  const blocked = await (await request.get("/sign-in", from(BOT))).text();
  expect(blocked).toContain("Acesso bloqueado");
  expect(blocked).toContain("fale com o administrador pelo WhatsApp");
  expect(blocked).toContain(BOT);
  expect(blocked).toContain("https://wa.me/5511913142143");
  expect(blocked).not.toContain("Receber link de acesso");
  expect((await request.get("/api/auth/get-session", from(BOT))).status()).toBe(403);
  expect((await request.get("/privacy", from(BOT))).status()).toBe(200);
  expect((await request.get("/sign-in", from("45.33.32.201"))).status()).toBe(200);

  await skipTutorial(page);
  await signInUnlockedAdmin(page);
  await page.goto("/admin/atividade");
  const list = page.getByTestId("blocked-addresses");
  await expect(list.getByText(BOT)).toBeVisible();
  await expect(list.getByText("Pediu um arquivo que só robô procura")).toBeVisible();
  if (process.env.FOTO_IP) await list.screenshot({ path: "/tmp/ip-admin.png" });
  await list.getByRole("button", { name: `Liberar o endereço ${BOT}` }).click();
  await expect(list.getByText("Nenhum endereço bloqueado agora.")).toBeVisible();
  await expect.poll(async () => (await request.get("/sign-in", from(BOT))).status(), { timeout: 15_000 }).toBe(200);
});

test("a tela de bloqueio cabe no celular e leva ao WhatsApp do administrador", async ({ page }) => {
  await prisma.$executeRawUnsafe(`INSERT INTO blocked_ips (ip, reason, detail) VALUES ('${BOT}', 'ai_probe_visit', 'teste') ON CONFLICT (ip) DO NOTHING`);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": BOT });
  await page.setViewportSize({ width: 390, height: 780 });
  await expect.poll(async () => (await page.goto("/sign-in"))?.status(), { timeout: 15_000 }).toBe(403);
  await expect(page.getByRole("heading", { name: "Acesso bloqueado" })).toBeVisible();
  const link = page.getByRole("link", { name: "Falar com o administrador" });
  await expect(link).toHaveAttribute("href", /^https:\/\/wa\.me\/5511913142143\?text=/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.FOTO_IP) await page.screenshot({ path: "/tmp/ip-bloqueado.png" });
});
