import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const api = vi.hoisted(() => ({ mark: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/looks-api", async (original) => ({ ...(await original<typeof import("@/lib/looks-api")>()), looksApi: { mark: api.mark } }));

import { LookGallery } from "./look-gallery";
import type { LookItem } from "@/lib/looks-api";

const item = (id: string, fields: Partial<LookItem> = {}): LookItem => ({
  id, file: `${id}.mp4`, kind: "video", size: 1000, created_at: "2026-12-20T13:00:00Z", posted: false, review: "", run_id: "r1", influencer: "Camila",
  product: { id: "p1", name: `Produto ${id}`, code: "111", has_image: true }, ...fields,
});
const items = [item("a"), item("b", { posted: true, influencer: "Naty" }), item("c", { review: "rejected" }), item("d", { kind: "image", file: "d.jpg" })];
const onChanged = vi.fn();
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const names = () => screen.queryAllByTestId("looks-result").map((card) => within(card).getByText(/^Produto /).textContent);

beforeEach(() => { api.mark.mockClear(); onChanged.mockReset(); });
afterEach(cleanup);

it("separa vídeos e imagens e filtra por situação e por influencer", () => {
  render(<LookGallery items={items} error="" onChanged={onChanged} onOpenFlow={() => undefined} />);
  expect(names()).toEqual(["Produto a", "Produto b"]);  // descartado fica fora de "Todos"
  fireEvent.click(screen.getByRole("button", { name: "Não postados" }));
  expect(names()).toEqual(["Produto a"]);
  fireEvent.click(screen.getByRole("button", { name: "Postados" }));
  expect(names()).toEqual(["Produto b"]);
  fireEvent.click(screen.getByRole("button", { name: "Descartados" }));
  expect(names()).toEqual(["Produto c"]);
  fireEvent.click(screen.getByRole("button", { name: "Todos" }));
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "Naty" } });
  expect(names()).toEqual(["Produto b"]);
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Imagens" }));
  expect(names()).toEqual(["Produto d"]);
});

it("marca como postado e desmarca, sempre com a palavra da situação no cartão", async () => {
  render(<LookGallery items={items} error="" onChanged={onChanged} onOpenFlow={() => undefined} />);
  const [first, second] = screen.getAllByTestId("looks-result");
  expect(within(first).getByText("Não postado")).toBeInTheDocument();
  expect(within(second).getByText("Postado")).toBeInTheDocument();
  fireEvent.click(within(first).getByRole("button", { name: "Marcar como postado" }));
  fireEvent.click(within(second).getByRole("button", { name: "Desmarcar postado" }));
  await flush();
  expect(api.mark.mock.calls).toEqual([["a", { posted: true }], ["b", { posted: false }]]);
  expect(onChanged).toHaveBeenCalledTimes(2);
});

it("comparar mostra a foto do produto ao lado do resultado e aprova ou descarta", async () => {
  render(<LookGallery items={items} error="" onChanged={onChanged} onOpenFlow={() => undefined} />);
  fireEvent.click(within(screen.getAllByTestId("looks-result")[0]).getByRole("button", { name: "Comparar" }));
  const dialog = screen.getByTestId("looks-compare");
  expect(within(dialog).getByAltText("Foto do produto Produto a")).toHaveAttribute("src", "/api/looks/products/p1/image");
  fireEvent.click(within(dialog).getByRole("button", { name: "Descartar" }));
  await flush();
  expect(api.mark).toHaveBeenCalledWith("a", { review: "rejected" });
  expect(screen.queryByTestId("looks-compare")).toBeNull();
});

it("vazio leva ao fluxo, e erro de carga aparece em português", () => {
  const openFlow = vi.fn();
  render(<LookGallery items={[]} error="" onChanged={onChanged} onOpenFlow={openFlow} />);
  fireEvent.click(screen.getByRole("button", { name: "Montar um fluxo" }));
  expect(openFlow).toHaveBeenCalled();
  cleanup();
  render(<LookGallery items={null} error="Sem conexão com o servidor." onChanged={onChanged} onOpenFlow={openFlow} />);
  expect(screen.getByText(/Não consegui carregar a galeria: Sem conexão com o servidor\./)).toBeInTheDocument();
});

it("o vídeo tem o botão Cortar, que abre a janela de corte; imagem e descartado não têm", () => {
  render(<LookGallery items={[item("a"), item("b", { cut: true })]} error="" onChanged={onChanged} onOpenFlow={() => undefined} />);
  const cards = screen.getAllByTestId("looks-result");
  expect(within(cards[1]).getByText(/, cortado$/)).toBeInTheDocument();
  fireEvent.click(within(cards[0]).getByRole("button", { name: "Cortar" }));
  expect(screen.getByTestId("looks-cutter")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Dividir aqui" })).toBeInTheDocument();
  cleanup();

  render(<LookGallery items={items} error="" onChanged={onChanged} onOpenFlow={() => undefined} />);
  fireEvent.click(screen.getByRole("button", { name: "Imagens" }));
  expect(screen.queryByRole("button", { name: "Cortar" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Vídeos" }));
  fireEvent.click(screen.getByRole("button", { name: "Descartados" }));
  expect(screen.queryByRole("button", { name: "Cortar" })).toBeNull();
});

it("com vídeo pronto, a galeria oferece montar o lote de postagem", () => {
  const onOpenPosting = vi.fn();
  const view = render(<LookGallery items={items} error="" onChanged={onChanged} onOpenFlow={() => undefined} onOpenPosting={onOpenPosting} />);
  expect(screen.getByTestId("looks-ready")).toHaveTextContent("1 vídeo pronto para postar. Monte o lote e leve para o celular.");
  fireEvent.click(screen.getByRole("button", { name: "Montar lote de postagem" }));
  expect(onOpenPosting).toHaveBeenCalled();
  view.unmount();

  render(<LookGallery items={[item("b", { posted: true }), item("c", { review: "rejected" }), item("d", { kind: "image", file: "d.jpg" })]} error="" onChanged={onChanged} onOpenFlow={() => undefined} onOpenPosting={onOpenPosting} />);
  expect(screen.queryByTestId("looks-ready")).toBeNull();
});
