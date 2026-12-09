import { expect, test } from "@playwright/test";

import { seed, signIn, skipTutorial } from "./helpers";

// Pedido do dono em 08/12: a modelagem lê o vídeo modelo e o membro marca o que muda (pessoa, cor da roupa, cenário).
const visual = {
  gender: "woman", person: "woman in her early 30s, long dark hair in a ponytail, light skin, slim", outfit: "plain crew-neck t-shirt", outfit_color: "white",
  setting: "small bright kitchen, white tiles, wooden counter with a blender, daylight from a window", framing: "handheld selfie, close-up from the chest up",
  action: "looks at the camera, lifts a glass jar, points at it, smiles", style: "raw phone UGC, energetic, no text on screen",
  setting_pt: "cozinha pequena e clara, com liquidificador na bancada", framing_pt: "selfie com o celular na mão, do peito para cima",
  action_pt: "olha para a câmera, levanta um pote de vidro, aponta para ele e sorri", person_pt: "mulher de uns 30 anos, cabelo escuro preso, camiseta branca",
};

test("mostra o que a IA viu no vídeo modelo e deixa marcar o que muda, sem rolar para o lado no celular", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, seed.regular.email, seed.regular.password);
  await skipTutorial(page);
  await page.addInitScript(([project]) => {
    // Só na primeira abertura: ao recarregar, vale o que o assistente guardou.
    if (window.sessionStorage.getItem("e2e-modelo")) return;
    window.sessionStorage.setItem("e2e-modelo", "1");
    window.localStorage.setItem("gv-clonagem-view-v2", "advanced");
    window.localStorage.setItem("gv-clonagem-v2", project);
  }, [JSON.stringify({ step: 1, reference: "Olha isso aqui, esse pote muda o seu café da manhã. Comente QUERO que eu te mando.", visual })]);
  await page.goto("/automacao");

  const box = page.getByTestId("model-look").first();
  await expect(box).toBeVisible();
  await expect(box).toContainText("cozinha pequena e clara, com liquidificador na bancada");
  await expect(box.getByRole("button", { name: "Pessoa" })).toHaveAttribute("aria-pressed", "true");
  await expect(box.getByTestId("swap-summary")).toContainText("Muda a pessoa. Ficam iguais ao modelo: a roupa, o cenário, o enquadramento e os gestos.");

  await box.getByRole("button", { name: "Cor da roupa" }).click();
  await expect(box.getByTestId("swap-summary")).toContainText("Muda a pessoa e a cor da roupa.");
  await box.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.FOTO_MODELO) {
    await box.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: "/tmp/modelar-pelo-video.png" });
  }

  // A escolha fica guardada no projeto.
  await page.reload();
  await expect(page.getByTestId("model-look").first().getByRole("button", { name: "Cor da roupa" })).toHaveAttribute("aria-pressed", "true");
});
