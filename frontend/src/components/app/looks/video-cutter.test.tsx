import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const api = vi.hoisted(() => ({ cut: vi.fn(async () => ({ id: "novo", file: "a_corte.mp4", seconds: 8, replaced: false })) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/looks-api", async (original) => ({ ...(await original<typeof import("@/lib/looks-api")>()), looksApi: { cut: api.cut } }));
vi.mock("sonner", () => ({ toast }));

import { VideoCutter } from "./video-cutter";
import type { LookItem } from "@/lib/looks-api";

const item: LookItem = { id: "a", file: "a.mp4", kind: "video", size: 1000, created_at: null, posted: false, review: "", run_id: "r1", influencer: "Lari", product: { id: "p1", name: "Ventilador", code: "111", has_image: true } };
const onClose = vi.fn();
const onSaved = vi.fn();
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const pieces = () => screen.getAllByTestId("looks-cutter-piece");
const line = () => screen.getByRole("slider", { name: "Posição no vídeo" });
const button = (name: string) => screen.getByRole("button", { name });

function open(duration = 20) {
  render(<VideoCutter item={item} onClose={onClose} onSaved={onSaved} />);
  const video = document.querySelector("video") as HTMLVideoElement;
  Object.defineProperty(video, "duration", { configurable: true, value: duration });
  fireEvent.loadedMetadata(video);
  return video;
}
const move = (times: number) => { for (let i = 0; i < times; i++) fireEvent.keyDown(line(), { key: "ArrowRight", shiftKey: true }); };

beforeEach(() => {
  api.cut.mockClear(); toast.success.mockReset(); toast.error.mockReset(); onClose.mockReset(); onSaved.mockReset();
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;  // sem miniaturas no teste
});
afterEach(cleanup);

it("divide na agulha, apaga o pedaço escolhido e salva só o que ficou", async () => {
  open(20);
  expect(pieces()).toHaveLength(1);
  expect(screen.getByTestId("looks-cutter-clock").textContent).toBe("00:00,0 / 20,0");
  expect(button("Dividir aqui")).toBeDisabled();           // colado no começo não divide
  expect(button("Apagar pedaço")).toBeDisabled();
  expect(button("Salvar corte")).toBeDisabled();           // nada foi cortado ainda

  move(8);
  expect(screen.getByTestId("looks-cutter-clock").textContent).toBe("00:08,0 / 20,0");
  fireEvent.click(button("Dividir aqui"));
  expect(pieces()).toHaveLength(2);
  expect(pieces()[1].dataset.selected).toBe("sim");        // o pedaço depois da agulha já vem escolhido
  expect(button("Salvar corte")).toBeDisabled();           // dividir sozinho não corta

  fireEvent.click(button("Apagar pedaço"));
  expect(pieces()).toHaveLength(1);
  expect(screen.getByTestId("looks-cutter-clock").textContent).toBe("00:08,0 / 8,0");

  fireEvent.click(button("Salvar corte"));
  await flush();
  expect(api.cut).toHaveBeenCalledWith("a", [[0, 8]], false);
  expect(toast.success).toHaveBeenCalledWith("Corte salvo na galeria, ao lado do original");
  expect(onSaved).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it("tira o pedaço do meio, desfaz um passo e troca o original quando a pessoa marca", async () => {
  const video = open(20);
  move(5);
  fireEvent.click(button("Dividir aqui"));
  move(4);
  fireEvent.click(button("Dividir aqui"));                 // pedaços: 0 a 5, 5 a 9, 9 a 20
  expect(pieces()).toHaveLength(3);
  fireEvent.keyDown(line(), { key: "Home" });
  move(6);                                                 // agulha no pedaço do meio
  fireEvent.click(button("Dividir aqui"));                 // 0 a 5, 5 a 6, 6 a 9, 9 a 20
  fireEvent.click(button("Desfazer"));
  expect(pieces()).toHaveLength(3);

  fireEvent.keyDown(line(), { key: "End" });
  fireEvent.click(button("Dividir aqui"));                 // no fim não divide
  expect(pieces()).toHaveLength(3);
  fireEvent.keyDown(line(), { key: "Home" });
  move(9);
  fireEvent.click(button("Dividir aqui"));                 // já é uma borda: nada muda
  expect(pieces()).toHaveLength(3);

  fireEvent.keyDown(line(), { key: "Home" });
  move(7);
  fireEvent.click(button("Dividir aqui"));                 // 0 a 5, 5 a 7, 7 a 9, 9 a 20, escolhido o 7 a 9
  fireEvent.click(button("Apagar pedaço"));
  expect(screen.getByTestId("looks-cutter-clock").textContent).toBe("00:07,0 / 18,0");
  expect(video.currentTime).toBe(9);                       // a agulha vai para o começo do pedaço seguinte

  fireEvent.click(screen.getByLabelText("Apagar o vídeo original depois de salvar"));
  fireEvent.click(button("Salvar corte"));
  await flush();
  expect(api.cut).toHaveBeenCalledWith("a", [[0, 7], [9, 20]], true);
  expect(toast.success).toHaveBeenCalledWith("Corte salvo no lugar do original");
});

it("mostra o erro do servidor e deixa a janela aberta", async () => {
  api.cut.mockRejectedValueOnce(new Error("Já existe um corte sendo gravado. Espere terminar e tente de novo."));
  open(10);
  move(5);
  fireEvent.click(button("Dividir aqui"));
  fireEvent.click(button("Apagar pedaço"));
  fireEvent.click(button("Salvar corte"));
  await flush();
  expect(toast.error).toHaveBeenCalledWith("Já existe um corte sendo gravado. Espere terminar e tente de novo.");
  expect(onClose).not.toHaveBeenCalled();
  expect(button("Salvar corte")).toBeEnabled();
});

it("fechada, não desenha nada", () => {
  render(<VideoCutter item={null} onClose={onClose} onSaved={onSaved} />);
  expect(screen.queryByTestId("looks-cutter")).toBeNull();
});
