import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { signInUnlockedAdmin, skipTutorial } from "./helpers";

// Um endereço público de mentira: o teste diz ao site de onde "veio" o pedido, como o Caddy faz em produção.
const BOT = "45.33.32.200";
const browser = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const from = (ip: string) => ({ headers: { "x-forwarded-for": ip, "user-agent": browser } });
const prisma = new PrismaClient();

// Uma conta só deste teste, ligada a um endereço (como o site grava quando a pessoa entra).
const LINKED = "45.33.32.210";
const memberId = `ip-e2e-${Date.now().toString(36)}`;
const memberEmail = `${memberId}@clipgringa.test`;

async function cleanUp() {
  await prisma.$executeRawUnsafe("DELETE FROM blocked_ips");
  await prisma.$executeRawUnsafe(`DELETE FROM account_ips WHERE ip LIKE '45.33.32.%'`);
  await prisma.$executeRawUnsafe(`DELETE FROM security_strikes WHERE user_id LIKE 'ip-e2e-%'`);
  await prisma.$executeRawUnsafe(`DELETE FROM users WHERE id LIKE 'ip-e2e-%'`);
}

test.beforeAll(cleanUp);
test.afterAll(async () => { await cleanUp(); await prisma.$disconnect(); });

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

test("a conta que entrou pelo endereço é bloqueada junto, e o administrador vê quem é e libera", async ({ page, request }) => {
  await prisma.$executeRawUnsafe(`INSERT INTO users (id, name, email, "emailVerified", is_admin, "updatedAt") VALUES ('${memberId}', 'Pessoa do Teste', '${memberEmail}', TRUE, FALSE, NOW())`);
  await prisma.$executeRawUnsafe(`INSERT INTO account_ips (user_id, ip) VALUES ('${memberId}', '${LINKED}')`);
  expect((await request.get("/llms.txt", from(LINKED))).status()).toBe(403);

  await skipTutorial(page);
  await signInUnlockedAdmin(page);
  await page.goto("/admin/atividade");
  const list = page.getByTestId("blocked-addresses");
  await expect(list.getByText(LINKED)).toBeVisible();
  await expect(list.getByText(memberEmail)).toBeVisible();
  await expect(list.getByText(/Conta bloqueada, entrou por aqui em/)).toBeVisible();
  if (process.env.FOTO_IP) await list.screenshot({ path: "/tmp/ip-admin-contas.png" });

  await list.getByRole("button", { name: `Liberar a conta ${memberEmail}` }).click();
  await expect(list.getByText(/Conta ativa, entrou por aqui em/)).toBeVisible();
  await list.getByRole("button", { name: `Bloquear a conta ${memberEmail}` }).click();
  await expect(list.getByText(/Conta bloqueada, entrou por aqui em/)).toBeVisible();
});
