import { afterEach, expect, it, vi } from "vitest";

import { PHONE_FOLDER, connectPhone, phoneFileName, usbBlockedByPage, usbErrorText, usbSupported } from "./phone-usb";

afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(document, "featurePolicy"); Reflect.deleteProperty(navigator, "usb"); });

it("o nome no celular leva a posição na frente e só letras seguras", () => {
  expect(phoneFileName(1, "Look_ab12cd34_V1_corte.mp4")).toBe("01_Look_ab12cd34_V1_corte.mp4");
  expect(phoneFileName(12, "Vídeo da Lari (final).mov")).toBe("12_Video_da_Lari_final.mp4");
  expect(phoneFileName(3, "$(rm -rf).mp4")).toBe("03_rm_-rf.mp4");
  expect(phoneFileName(4, "...")).toBe("04_video.mp4");
  expect(PHONE_FOLDER).toBe("/sdcard/Movies/ClipGringa");
});

it("navegador sem WebUSB não tenta conectar e explica o que usar", async () => {
  expect(usbSupported()).toBe(false);
  await expect(connectPhone()).rejects.toThrow("Abra o ClipGringa no Chrome ou no Edge do computador.");
});

it("sabe quando a página foi carregada com o USB bloqueado", () => {
  expect(usbBlockedByPage()).toBe(false);   // sem a informação, tenta
  Object.defineProperty(document, "featurePolicy", { configurable: true, value: { allowsFeature: (name: string) => name !== "usb" } });
  expect(usbBlockedByPage()).toBe(true);
  Object.defineProperty(document, "featurePolicy", { configurable: true, value: { allowsFeature: () => true } });
  expect(usbBlockedByPage()).toBe(false);
});

it("traduz os erros do cabo para o que a pessoa precisa fazer", () => {
  expect(usbErrorText({ name: "NotFoundError" })).toContain("Nenhum celular escolhido");
  expect(usbErrorText({ name: "SecurityError" })).toContain("Recarregue a página");
  expect(usbErrorText({ name: "DeviceBusyError" })).toContain("outro programa");
  expect(usbErrorText(new Error("Unable to claim interface."))).toContain("outro programa");
  expect(usbErrorText({ name: "NetworkError", message: "A transfer error has occurred." })).toContain("A conexão com o celular caiu");
  expect(usbErrorText(new Error("qualquer outra coisa"))).toContain("toque em Permitir no celular");
});

it("quem fecha a janela de escolha do navegador recebe a orientação, sem erro técnico", async () => {
  const requestDevice = vi.fn(async () => { throw Object.assign(new Error("No device selected."), { name: "NotFoundError" }); });
  Object.defineProperty(navigator, "usb", { configurable: true, value: { requestDevice, getDevices: async () => [], addEventListener: () => undefined, removeEventListener: () => undefined } });
  expect(usbSupported()).toBe(true);
  await expect(connectPhone()).rejects.toThrow("Nenhum celular escolhido. Ligue o cabo, ative a Depuração USB e tente de novo.");
});
