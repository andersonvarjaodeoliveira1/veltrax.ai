import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { seed, signIn, skipTutorial } from "./helpers";

// Pedido do dono em 16/12: o feedback do membro vai para o e-mail dele. Aqui os e-mails caem em e2e/.outbox, sem sair de verdade.
const OUTBOX = path.join(process.cwd(), "e2e", ".outbox");
const OWNER = "contatoafilink@gmail.com";
type Sent = { to: string; subject: string; text: string; html: string; reply_to?: string };

function ownerMail(marker: string): Sent[] {
  return fs.readdirSync(OUTBOX).sort().map((file) => JSON.parse(fs.readFileSync(path.join(OUTBOX, file), "utf8")) as Sent)
    .filter((mail) => mail.to === OWNER && mail.text.includes(marker));
}

// A abertura automática fica desligada nos testes (NEXT_PUBLIC_SUGGESTION_POPUP=off); aqui o popup abre pelo evento.
test("popup de feedback manda para o e-mail do dono, com resposta para o membro", async ({ page }) => {
  const marker = `Escolher o tamanho dos cortes ${Date.now()}`;
  await skipTutorial(page);
  await signIn(page, seed.regular.email, seed.regular.password);
  await page.goto("/");
  await expect(page.getByTestId("robot-notice")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("cg-abrir-sugestao")));
  const popup = page.getByTestId("suggestion-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("button", { name: "Enviar feedback" })).toBeDisabled();
  await popup.getByLabel("O que podemos melhorar?").fill(marker);
  await popup.getByLabel("Alguma coisa está com problema?").fill("O corte ficou sem legenda");
  if (process.env.FOTO_SUGESTAO) await page.screenshot({ path: "/tmp/feedback-popup.png" });
  // Quem prefere ainda manda pelo WhatsApp do dono.
  const whats = new URL((await popup.getByRole("link", { name: "Prefiro mandar pelo WhatsApp" }).getAttribute("href")) ?? "");
  expect(whats.origin + whats.pathname).toBe("https://wa.me/5511913142143");
  await popup.getByRole("button", { name: "Enviar feedback" }).click();
  await expect(popup.getByText("Recebido, obrigado")).toBeVisible();
  if (process.env.FOTO_SUGESTAO) await page.screenshot({ path: "/tmp/feedback-popup-recebido.png" });

  await expect.poll(() => ownerMail(marker).length).toBe(1);
  const [mail] = ownerMail(marker);
  expect(mail.reply_to).toBe(seed.regular.email);
  expect(mail.subject).toBe(`Feedback do ClipGringa, ${seed.regular.email}`);
  expect(mail.text).toContain("O corte ficou sem legenda");
  expect(mail.text).toContain("popup dentro do ClipGringa");

  await popup.getByRole("button", { name: "Concluir" }).click();
  await expect(popup).toBeHidden();
});

test("página pública de feedback (link do e-mail) funciona sem login", async ({ page }) => {
  const marker = `Não consegui entrar ${Date.now()}`;
  await page.goto("/feedback");
  await expect(page.getByRole("heading", { name: "Conte como está sendo" })).toBeVisible();
  const form = page.getByTestId("feedback-form");
  await expect(form.getByRole("button", { name: "Enviar feedback" })).toBeDisabled();
  await form.getByLabel("Alguma coisa está com problema?").fill(marker);
  await form.getByLabel("Seu e-mail (opcional)").fill("visitante@clipgringa.test");
  if (process.env.FOTO_SUGESTAO) await page.screenshot({ path: "/tmp/feedback-pagina.png" });
  await form.getByRole("button", { name: "Enviar feedback" }).click();
  await expect(page.getByTestId("feedback-done")).toContainText("Recebido, obrigado");

  await expect.poll(() => ownerMail(marker).length).toBe(1);
  const [mail] = ownerMail(marker);
  expect(mail.reply_to).toBe("visitante@clipgringa.test");
  expect(mail.text).toContain("página de feedback (link do e-mail)");

  if (process.env.FOTO_SUGESTAO) {
    await page.goto("/feedback");
    await page.setViewportSize({ width: 390, height: 780 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: "/tmp/feedback-celular.png" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
