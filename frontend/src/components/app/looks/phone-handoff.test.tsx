import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const usb = vi.hoisted(() => ({ supported: true, blocked: false }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/phone-usb", async (original) => ({ ...(await original<typeof import("@/lib/phone-usb")>()), usbSupported: () => usb.supported, usbBlockedByPage: () => usb.blocked }));

import { PhoneHandoff } from "./phone-handoff";
import type { PostFlowItem } from "@/lib/looks-api";
import type { UsbPhone } from "@/lib/phone-usb";

const item = (id: string, posted = false): PostFlowItem => ({ id, file: `Look_${id}_V1.mp4`, size: 1000, posted, influencer: "Lari", product: { name: `Produto ${id}`, code: "1729", link: "" } });
const list = [item("a", true), item("b"), item("c")];
const LINK = "https://clipgringa.gringatools.com/looks/postagem?fluxo=um";
const flush = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const fakePhone = () => ({ name: "SM-A546E", push: vi.fn(async (name: string, body: ReadableStream<Uint8Array>) => { void name; void body; }), close: vi.fn(async () => undefined) }) satisfies UsbPhone;
const fetched: string[] = [];

beforeEach(() => {
  usb.supported = true; usb.blocked = false; fetched.length = 0;
  toast.success.mockReset(); toast.error.mockReset();
  window.sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { fetched.push(url); return { ok: true, body: { de: url } }; }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("abre no QR code e explica as duas opções lado a lado", () => {
  render(<PhoneHandoff link={LINK} list={list} />);
  const box = screen.getByTestId("looks-phone");
  expect(within(box).getByRole("button", { name: "QR code" })).toHaveAttribute("aria-pressed", "true");
  expect(within(box).getByRole("img", { name: "QR code para abrir este lote no celular" })).toBeInTheDocument();
  expect(within(box).getByText(/Funciona em iPhone e Android, sem cabo\./)).toBeInTheDocument();

  fireEvent.click(within(box).getByRole("button", { name: "Cabo USB" }));
  expect(screen.queryByTestId("looks-phone-qr")).toBeNull();
  expect(within(box).getByText(/Só Android\./)).toBeInTheDocument();
  expect(within(box).getByText("1. No celular, ative a Depuração USB (Configurações, Opções do desenvolvedor).")).toBeInTheDocument();
  expect(within(box).getByText(/O cabo só copia os vídeos\./)).toBeInTheDocument();
  expect(within(box).getByText("Como ativar a Depuração USB")).toBeInTheDocument();
  expect(within(box).getByText("2. Toque 7 vezes em Número da versão (na Samsung fica em Informações do software).")).toBeInTheDocument();
  expect(window.sessionStorage.getItem("cg-looks-celular")).toBe("usb");
});

it("pelo cabo: conecta, pede para permitir no celular e copia só os vídeos que faltam postar, na ordem da fila", async () => {
  const phone = fakePhone();
  let allow: (() => void) | undefined;
  let finish: ((value: UsbPhone) => void) | undefined;
  const connect = vi.fn((onWaiting?: () => void) => { allow = onWaiting; return new Promise<UsbPhone>((resolve) => { finish = resolve; }); });
  render(<PhoneHandoff link={LINK} list={list} connect={connect} />);
  fireEvent.click(screen.getByRole("button", { name: "Cabo USB" }));
  fireEvent.click(screen.getByRole("button", { name: "Conectar o celular" }));
  expect(screen.getByText("Escolha o celular na janela do navegador.")).toBeInTheDocument();
  act(() => allow?.());
  expect(screen.getByText("Atenção: olhe o celular e toque em Permitir.")).toBeInTheDocument();
  await act(async () => { finish?.(phone); });
  expect(screen.getByText("Conectado: SM-A546E")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Enviar 2 vídeos ao celular" }));
  await flush();
  expect(fetched).toEqual(["/api/multiplier/flow-videos/b/file", "/api/multiplier/flow-videos/c/file"]);
  expect(phone.push.mock.calls.map((call) => call[0])).toEqual(["02_Look_b_V1.mp4", "03_Look_c_V1.mp4"]);   // a posição é a da fila do lote
  expect(screen.getByText("Pronto: 2 vídeos copiados para o álbum ClipGringa do celular.")).toBeInTheDocument();
  expect(toast.success).toHaveBeenCalledWith("2 vídeos copiados para o celular");
  expect(screen.getByRole("button", { name: "Enviar de novo" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Desconectar o celular" }));
  await flush();
  expect(phone.close).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Conectar o celular" })).toBeInTheDocument();
});

it("com tudo postado, o cabo manda o lote inteiro", async () => {
  const phone = fakePhone();
  render(<PhoneHandoff link={LINK} list={[item("a", true)]} connect={async () => phone} />);
  fireEvent.click(screen.getByRole("button", { name: "Cabo USB" }));
  fireEvent.click(screen.getByRole("button", { name: "Conectar o celular" }));
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Enviar 1 vídeo ao celular" }));
  await flush();
  expect(phone.push.mock.calls.map((call) => call[0])).toEqual(["01_Look_a_V1.mp4"]);
  expect(screen.getByText("Pronto: 1 vídeo copiado para o álbum ClipGringa do celular.")).toBeInTheDocument();
});

it("mostra o erro da conexão e o da cópia que parou no meio, e deixa tentar de novo", async () => {
  const connect = vi.fn(async (): Promise<UsbPhone> => { throw new Error("Nenhum celular escolhido. Ligue o cabo, ative a Depuração USB e tente de novo."); });
  const { unmount } = render(<PhoneHandoff link={LINK} list={list} connect={connect} />);
  fireEvent.click(screen.getByRole("button", { name: "Cabo USB" }));
  fireEvent.click(screen.getByRole("button", { name: "Conectar o celular" }));
  await flush();
  expect(screen.getByRole("alert")).toHaveTextContent("Nenhum celular escolhido.");
  expect(screen.getByRole("button", { name: "Conectar o celular" })).toBeEnabled();
  unmount();

  const phone = fakePhone();
  phone.push.mockImplementationOnce(async () => undefined).mockImplementationOnce(async () => { throw new Error("transfer error"); });
  render(<PhoneHandoff link={LINK} list={list} connect={async () => phone} />);
  fireEvent.click(screen.getByRole("button", { name: "Conectar o celular" }));   // a opção do cabo ficou lembrada
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Enviar 2 vídeos ao celular" }));
  await flush();
  expect(screen.getByRole("alert")).toHaveTextContent("A cópia parou no vídeo 2 de 2. Confira o cabo e envie de novo.");
  expect(screen.getByRole("button", { name: "Enviar 2 vídeos ao celular" })).toBeEnabled();
});

it("navegador sem USB mostra o que usar, e página carregada com o USB bloqueado recarrega antes de conectar", async () => {
  usb.supported = false;
  const { unmount } = render(<PhoneHandoff link={LINK} list={list} />);
  fireEvent.click(screen.getByRole("button", { name: "Cabo USB" }));
  expect(screen.getByText(/Este navegador não conversa com o cabo USB\./)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Conectar o celular" })).toBeNull();
  unmount();

  usb.supported = true; usb.blocked = true;
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const connect = vi.fn(async () => fakePhone());
  render(<PhoneHandoff link={LINK} list={list} connect={connect} />);
  fireEvent.click(screen.getByRole("button", { name: "Conectar o celular" }));
  await flush();
  expect(reload).toHaveBeenCalled();
  expect(connect).not.toHaveBeenCalled();
  expect(window.sessionStorage.getItem("cg-looks-celular")).toBe("usb");   // volta já na opção do cabo
});
