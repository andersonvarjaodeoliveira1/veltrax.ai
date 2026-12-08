import { expect, test } from "@playwright/test";

import { PrismaClient } from "../src/generated/prisma";
import { seed, signIn, skipTutorial } from "./helpers";

// Pedido do dono em 08/12: atitude suspeita abre um aviso que só fecha em "Entendido".
// (A segunda ocorrência, que bloqueia a conta, é coberta nos testes do servidor: aqui ela derrubaria a
// conta de membro que as outras specs usam.)
const prisma = new PrismaClient();

async function clearWarning() {
  await prisma.$executeRawUnsafe(`DELETE FROM security_strikes WHERE user_id IN (SELECT id FROM users WHERE email = '${seed.regular.email}')`);
}

test.beforeAll(clearWarning);
test.afterAll(async () => { await clearWarning(); await prisma.$disconnect(); });

test("atitude suspeita abre o aviso, que fica até a pessoa apertar Entendido", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 740 });
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  // O vigia só escuta o teclado depois de montado: a consulta de situação é o sinal de que ele já está de pé.
  await Promise.all([page.waitForResponse((r) => r.url().includes("/api/security/status")), page.goto("/")]);

  await page.keyboard.press("F12");
  const aviso = page.getByRole("alertdialog", { name: "Aviso de segurança" });
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText("Atitudes suspeitas podem bloquear o seu acesso à ferramenta");
  // Cabe no celular, sem rolar para o lado.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.FOTO_AVISO) await page.screenshot({ path: "/tmp/aviso-seguranca.png" });

  // Sem apertar o botão, o aviso volta em qualquer tela.
  await page.keyboard.press("Escape");
  await page.goto("/list");
  await expect(aviso).toBeVisible();

  await aviso.getByRole("button", { name: "Entendido" }).click();
  await expect(aviso).toBeHidden();
  await page.reload();
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(aviso).toBeHidden();

  // A conta continua entrando normalmente: foi só o aviso.
  const sessao = await page.evaluate(async () => (await (await fetch("/api/auth/get-session", { cache: "no-store" })).json()) as { user?: unknown } | null);
  expect(sessao?.user ?? null).not.toBeNull();
});
