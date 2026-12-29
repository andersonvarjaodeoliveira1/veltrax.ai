import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { LookItem, PostFlow, PostFlowFields } from "@/lib/looks-api";

const state = vi.hoisted(() => ({ flows: [] as PostFlow[] }));
const api = vi.hoisted(() => ({
  postFlows: vi.fn(), postFlow: vi.fn(), createPostFlow: vi.fn(), updatePostFlow: vi.fn(), duplicatePostFlow: vi.fn(), deletePostFlow: vi.fn(), mark: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/looks-api", async (original) => ({ ...(await original<typeof import("@/lib/looks-api")>()), looksApi: api }));
vi.mock("sonner", () => ({ toast }));

import { PostFlows, stateText } from "./post-flows";

const video = (id: string, fields: Partial<LookItem> = {}): LookItem => ({
  id, file: `${id}.mp4`, kind: "video", size: 1000, created_at: "2026-12-28T13:00:00Z", posted: false, review: "", run_id: "r1", influencer: "Lari",
  product: { id: "p1", name: `Produto ${id}`, code: "111", has_image: true }, ...fields,
});
const gallery = [video("a"), video("b"), video("c", { posted: true }), video("d", { influencer: "Camila" }), video("e", { review: "rejected" }), video("f", { kind: "image", file: "f.jpg" })];
const flowOf = (id: string, ids: string[], fields: Partial<PostFlow> = {}): PostFlow => {
  const items = ids.map((videoId) => { const found = gallery.find((entry) => entry.id === videoId)!; return { id: videoId, file: found.file, size: 1000, posted: found.posted, influencer: found.influencer, product: { name: found.product.name, code: "1729", link: "" } }; });
  const posted = items.filter((entry) => entry.posted).length;
  return { id, name: `Fluxo de postagem ${id}`, influencer: "", caption: "", created_at: "2026-12-28T13:00:00Z", total: items.length, posted,
    state: items.length === 0 ? "vazio" : posted >= items.length ? "concluido" : posted > 0 ? "andamento" : "pronto", items, ...fields };
};
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const onGalleryChanged = vi.fn();
const show = () => render(<PostFlows items={gallery} onGalleryChanged={onGalleryChanged} onOpenGallery={() => undefined} />);

beforeEach(() => {
  window.history.replaceState(null, "", "/looks/postagem");
  state.flows = [];
  for (const mock of Object.values(api)) mock.mockReset();
  toast.success.mockReset(); toast.error.mockReset(); onGalleryChanged.mockReset();
  api.postFlows.mockImplementation(async () => ({ flows: state.flows.map((flow) => ({ ...flow, items: undefined })), limit: 50 }));
  api.postFlow.mockImplementation(async (id: string) => ({ flow: state.flows.find((flow) => flow.id === id)! }));
  api.createPostFlow.mockImplementation(async () => { const flow = flowOf("novo", []); state.flows = [flow, ...state.flows]; return { flow }; });
  api.updatePostFlow.mockImplementation(async (id: string, fields: PostFlowFields) => {
    const current = state.flows.find((flow) => flow.id === id)!;
    const next = { ...flowOf(id, fields.video_ids ?? (current.items ?? []).map((item) => item.id)), name: fields.name ?? current.name, influencer: fields.influencer ?? current.influencer, caption: fields.caption ?? current.caption };
    state.flows = state.flows.map((flow) => (flow.id === id ? next : flow));
    return { flow: next };
  });
  api.duplicatePostFlow.mockImplementation(async () => ({ id: "copia" }));
  api.deletePostFlow.mockImplementation(async (id: string) => { state.flows = state.flows.filter((flow) => flow.id !== id); return { ok: true }; });
  api.mark.mockImplementation(async (id: string, fields: { posted?: boolean }) => {
    state.flows = state.flows.map((flow) => { const items = (flow.items ?? []).map((item) => (item.id === id ? { ...item, posted: Boolean(fields.posted) } : item)); const posted = items.filter((item) => item.posted).length;
      return { ...flow, items, posted, state: posted >= items.length ? "concluido" : posted > 0 ? "andamento" : "pronto" }; });
    return { ok: true };
  });
});
afterEach(cleanup);

it("a situação do lote sempre vem com palavra", () => {
  expect(stateText({ state: "vazio", total: 0, posted: 0 })).toBe("Sem vídeos");
  expect(stateText({ state: "pronto", total: 6, posted: 0 })).toBe("Pronto para postar");
  expect(stateText({ state: "andamento", total: 6, posted: 2 })).toBe("Em andamento, 2 de 6");
  expect(stateText({ state: "concluido", total: 6, posted: 6 })).toBe("Concluído, 6 de 6");
});

it("lista os fluxos com a situação, duplica e apaga só depois de confirmar", async () => {
  state.flows = [flowOf("um", ["a", "c"], { influencer: "Lari" }), flowOf("dois", [])];
  show();
  await flush();
  const rows = screen.getAllByTestId("looks-post-flow");
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getByText("Em andamento, 1 de 2")).toBeInTheDocument();
  expect(within(rows[0]).getByText("criado em 28/12/2026, Lari, 2 vídeos")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Sem vídeos")).toBeInTheDocument();

  fireEvent.click(within(rows[0]).getByRole("button", { name: "Duplicar Fluxo de postagem um" }));
  await flush();
  expect(api.duplicatePostFlow).toHaveBeenCalledWith("um");

  fireEvent.click(within(rows[1]).getByRole("button", { name: "Apagar Fluxo de postagem dois" }));
  expect(api.deletePostFlow).not.toHaveBeenCalled();
  fireEvent.click(within(rows[1]).getByRole("button", { name: "Apagar mesmo" }));
  await flush();
  expect(api.deletePostFlow).toHaveBeenCalledWith("dois");
  expect(screen.getAllByTestId("looks-post-flow")).toHaveLength(1);
});

it("sem fluxo nenhum explica o que fazer, e criar já abre o lote na escolha dos vídeos", async () => {
  show();
  await flush();
  expect(screen.getByText("Nenhum fluxo ainda")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Criar fluxo vazio" }));
  await flush();
  expect(screen.getByTestId("looks-post-editor")).toBeInTheDocument();
  expect(window.location.search).toBe("?fluxo=novo");
  const picker = screen.getByTestId("looks-post-videos");
  // só vídeos não descartados; com "Só não postados" ligado, o postado fica de fora
  expect(within(picker).getAllByRole("button", { name: /^Pôr no lote/ })).toHaveLength(3);

  fireEvent.click(within(picker).getByRole("button", { name: "Pôr no lote: Produto b, b.mp4" }));
  await flush();
  expect(api.updatePostFlow).toHaveBeenLastCalledWith("novo", { video_ids: ["b"] });
  fireEvent.click(within(screen.getByTestId("looks-post-videos")).getByRole("button", { name: "Pôr no lote: Produto a, a.mp4" }));
  await flush();
  expect(api.updatePostFlow).toHaveBeenLastCalledWith("novo", { video_ids: ["b", "a"] });
  fireEvent.click(within(screen.getByTestId("looks-post-videos")).getByRole("button", { name: "Tirar do lote: Produto b, b.mp4" }));
  await flush();
  expect(api.updatePostFlow).toHaveBeenLastCalledWith("novo", { video_ids: ["a"] });
  expect(screen.getByText("Pronto para postar")).toBeInTheDocument();
});

it("define a influencer e a legenda do lote", async () => {
  state.flows = [flowOf("um", ["a"])];
  window.history.replaceState(null, "", "/looks/postagem?fluxo=um");   // como chega pelo QR code
  show();
  await flush();
  const steps = within(screen.getByRole("list", { name: "Etapas do fluxo" }));
  expect(steps.getAllByRole("button").map((step) => step.textContent)).toEqual([
    "DefinidoVídeos1 vídeo", "FaltaInfluencerqualquer conta", "FaltaConteúdosem legenda", "DefinidoPublicaçãopelo celular", "FaltaResultados0 de 1 postado",
  ]);

  fireEvent.click(steps.getByRole("button", { name: /Influencer/ }));
  fireEvent.click(within(screen.getByTestId("looks-post-influencer")).getByRole("button", { name: "Lari" }));
  await flush();
  expect(api.updatePostFlow).toHaveBeenLastCalledWith("um", { influencer: "Lari" });

  fireEvent.click(steps.getByRole("button", { name: /Conteúdo/ }));
  const save = screen.getByRole("button", { name: "Salvar legenda" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Legenda dos vídeos deste lote (com as hashtags)"), { target: { value: "Achado do dia #tiktokshop" } });
  fireEvent.click(save);
  await flush();
  expect(api.updatePostFlow).toHaveBeenLastCalledWith("um", { caption: "Achado do dia #tiktokshop" });
  expect(toast.success).toHaveBeenLastCalledWith("Legenda salva");
  expect(steps.getByRole("button", { name: /Conteúdo/ }).textContent).toBe("DefinidoConteúdolegenda pronta");
});

it("a fila mostra um vídeo por vez, com o QR code do celular, e anda quando a pessoa posta", async () => {
  const writeText = vi.fn(async (text: string) => void text);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  state.flows = [flowOf("um", ["a", "b"], { caption: "Achado do dia" })];
  window.history.replaceState(null, "", "/looks/postagem?fluxo=um");
  show();
  await flush();
  const queue = screen.getByTestId("looks-post-publish");
  expect(within(queue).getByText("Vídeo 1 de 2")).toBeInTheDocument();
  expect(within(queue).getByText("Produto a")).toBeInTheDocument();
  expect(within(queue).getByRole("img", { name: "QR code para abrir este lote no celular" })).toBeInTheDocument();
  expect(within(queue).queryByRole("button", { name: "Compartilhar vídeo" })).toBeNull();   // no computador não há compartilhar: fica o Baixar
  expect(within(queue).getByRole("link", { name: "Baixar vídeo" })).toHaveAttribute("href", "/api/multiplier/flow-videos/a/file?download=1");

  fireEvent.click(within(queue).getByRole("button", { name: "Copiar legenda" }));
  fireEvent.click(within(queue).getByRole("button", { name: "Copiar ID do produto (1729)" }));
  fireEvent.click(within(queue).getByRole("button", { name: "Copiar link" }));
  await flush();
  expect(writeText.mock.calls.map((call) => call[0])).toEqual(["Achado do dia", "1729", `${window.location.origin}/looks/postagem?fluxo=um`]);

  fireEvent.click(within(queue).getByRole("button", { name: "Pular este por enquanto" }));
  expect(within(screen.getByTestId("looks-post-publish")).getByText("Vídeo 2 de 2")).toBeInTheDocument();
  fireEvent.click(within(screen.getByTestId("looks-post-publish")).getByRole("button", { name: "Postei, próximo" }));
  await flush();
  expect(api.mark).toHaveBeenLastCalledWith("b", { posted: true });
  expect(onGalleryChanged).toHaveBeenCalled();
  expect(within(screen.getByTestId("looks-post-publish")).getByText("Vídeo 1 de 2")).toBeInTheDocument();
  fireEvent.click(within(screen.getByTestId("looks-post-publish")).getByRole("button", { name: "Postei, próximo" }));
  await flush();
  expect(screen.getByTestId("looks-post-done")).toHaveTextContent("Lote concluído2 de 2 vídeos marcados como postados.");
  expect(screen.getByText("Concluído, 2 de 2")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Resultados/ }));
  const results = screen.getByTestId("looks-post-results");
  fireEvent.click(within(results).getAllByRole("button", { name: "Desmarcar" })[0]);
  await flush();
  expect(api.mark).toHaveBeenLastCalledWith("a", { posted: false });

  fireEvent.click(screen.getByRole("button", { name: "Voltar para os fluxos" }));
  await flush();
  expect(window.location.search).toBe("");
  expect(screen.getByTestId("looks-posts")).toBeInTheDocument();
});

it("lote que não existe mais mostra o erro e o caminho de volta", async () => {
  api.postFlow.mockRejectedValueOnce(new Error("Não encontrei esse fluxo de postagem."));
  window.history.replaceState(null, "", "/looks/postagem?fluxo=sumiu");
  show();
  await flush();
  expect(screen.getByText("Não consegui abrir este fluxo: Não encontrei esse fluxo de postagem.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Voltar para os fluxos" }));
  await flush();
  expect(screen.getByTestId("looks-posts")).toBeInTheDocument();
});

it("com vídeos prontos na Galeria, um clique monta o lote com eles e já abre a fila", async () => {
  api.createPostFlow.mockImplementation(async (fields: PostFlowFields) => { const flow = flowOf("novo", fields.video_ids ?? []); state.flows = [flow, ...state.flows]; return { flow }; });
  show();
  await flush();
  expect(screen.getByText(/Você tem 3 vídeos prontos na Galeria\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Criar lote com 3 vídeos prontos" }));
  await flush();
  // não postados e não descartados, do mais antigo para o mais novo (a galeria vem do mais novo para o mais antigo)
  expect(api.createPostFlow).toHaveBeenCalledWith({ video_ids: ["d", "b", "a"] });
  expect(within(screen.getByTestId("looks-post-publish")).getByText("Vídeo 1 de 3")).toBeInTheDocument();
});

it("sem vídeo pronto, só existe Criar fluxo e o caminho para a Galeria", async () => {
  const onOpenGallery = vi.fn();
  render(<PostFlows items={[video("c", { posted: true }), video("e", { review: "rejected" })]} onGalleryChanged={onGalleryChanged} onOpenGallery={onOpenGallery} />);
  await flush();
  expect(screen.queryByRole("button", { name: /Criar lote com/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Criar fluxo" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Abrir a Galeria" }));
  expect(onOpenGallery).toHaveBeenCalled();
});

it("avisa a página quando um lote abre e quando fecha, para a fila ganhar a tela no celular", async () => {
  state.flows = [flowOf("um", ["a"])];
  const onFocus = vi.fn();
  render(<PostFlows items={gallery} onGalleryChanged={onGalleryChanged} onOpenGallery={() => undefined} onFocus={onFocus} />);
  await flush();
  expect(onFocus).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
  await flush();
  expect(onFocus).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: "Voltar para os fluxos" }));
  await flush();
  expect(onFocus).toHaveBeenLastCalledWith(false);
});
