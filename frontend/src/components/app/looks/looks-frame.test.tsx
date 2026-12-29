import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const nav = vi.hoisted(() => ({ path: "/looks", push: vi.fn() }));
const api = vi.hoisted(() => ({ status: vi.fn(), setAudience: vi.fn(), products: vi.fn(), gallery: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ push: nav.push }) }));
vi.mock("@/lib/auth-client", () => ({ useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }) }));
vi.mock("@/lib/looks-api", async (original) => ({ ...(await original<typeof import("@/lib/looks-api")>()), looksApi: api }));
vi.mock("./look-flow", () => ({ MAX_FLOW_POSES: 6, LookFlow: ({ poses, active, pickRequest, onOpenShowcase, onOpenGallery }: { poses: string[]; active: boolean; pickRequest: { id: string } | null; onOpenShowcase: () => void; onOpenGallery: () => void }) => (
  <div data-testid="flow" data-active={String(active)}>poses {poses.join(",")} pedido {pickRequest?.id ?? "nenhum"}
    <button type="button" onClick={onOpenShowcase}>Abrir a Vitrine</button><button type="button" onClick={onOpenGallery}>Abrir a Galeria</button></div>
) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { LOOKS_ACCESS_EVENT, looksAccess } from "@/lib/looks-api";
import { LooksFrame, useLooks } from "./looks-frame";

const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
function Child() {
  const { products, poses, togglePose, pickForFlow, setFocus } = useLooks();
  return <div data-testid="child">{products?.length ?? "?"} produtos, poses {poses.join(",")}<button type="button" onClick={() => togglePose("caminhada")}>Usar caminhada</button><button type="button" onClick={() => pickForFlow("p1")}>Gerar look</button><button type="button" onClick={() => setFocus(true)}>Abrir lote</button></div>;
}
async function open(path: string) {
  nav.path = path;
  const view = render(<LooksFrame><Child /></LooksFrame>);
  await flush();
  return view;
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.localStorage.setItem("cg-looks-guia-visto", "1");   // o passo a passo já foi visto; os testes dele tiram a marca
  nav.push.mockReset();
  api.status.mockReset().mockResolvedValue({ can_view: true, admin: true, open: false, audience: "admin" });
  api.setAudience.mockReset().mockResolvedValue({ ok: true, audience: "members" });
  api.products.mockReset().mockResolvedValue({ products: [{ id: "p1", name: "Conjunto rosa", code: "", link: "", influencer: "", look: "", created_at: null }], limit: 400 });
  api.gallery.mockReset().mockResolvedValue({ items: [] });
});
afterEach(cleanup);

it("membro com a tela fechada vê o aviso de teste e nada é carregado", async () => {
  api.status.mockResolvedValue({ can_view: false, admin: false, open: false });
  await open("/looks/vitrine");
  expect(screen.getByTestId("looks-closed")).toHaveTextContent("por enquanto só o administrador usa");
  expect(screen.queryByTestId("child")).toBeNull();
  expect(screen.queryByTestId("flow")).toBeNull();
  expect(api.products).not.toHaveBeenCalled();
});

it("cada página tem o seu título, e o fluxo fica montado (escondido) fora da página dele", async () => {
  const view = await open("/looks");
  expect(screen.getByRole("heading", { level: 1, name: "Fluxo de looks (EM CONSTRUÇÃO)" })).toBeInTheDocument();
  expect(screen.getByTestId("flow")).toBeVisible();
  expect(screen.getByTestId("flow")).toHaveAttribute("data-active", "true");
  fireEvent.click(screen.getByRole("button", { name: "Abrir a Vitrine" }));
  expect(nav.push).toHaveBeenCalledWith("/looks/vitrine");
  fireEvent.click(screen.getByRole("button", { name: "Abrir a Galeria" }));
  expect(nav.push).toHaveBeenLastCalledWith("/looks/galeria");

  nav.path = "/looks/prompts";
  view.rerender(<LooksFrame><Child /></LooksFrame>);
  expect(screen.getByRole("heading", { level: 1, name: "Prompts de poses (EM CONSTRUÇÃO)" })).toBeInTheDocument();
  expect(screen.getByTestId("flow")).not.toBeVisible();
  // A pose marcada na página de Prompts chega ao fluxo, que continua montado.
  fireEvent.click(screen.getByRole("button", { name: "Usar caminhada" }));
  expect(screen.getByTestId("flow")).toHaveTextContent("poses espelho-zoom,giro,caminhada");
  expect(screen.getByTestId("flow")).toHaveAttribute("data-active", "false");
  expect(screen.getByTestId("child")).toHaveTextContent("1 produtos");
  // "Gerar look" na Vitrine: o produto chega marcado no fluxo e a página do fluxo abre.
  fireEvent.click(screen.getByRole("button", { name: "Gerar look" }));
  expect(screen.getByTestId("flow")).toHaveTextContent("pedido p1");
  expect(nav.push).toHaveBeenLastCalledWith("/looks");

  const pages = within(screen.getByRole("navigation", { name: "Páginas do Looks com IA" }));
  expect(pages.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/looks", "/looks/vitrine", "/looks/prompts", "/looks/galeria", "/looks/postagem"]);
  expect(pages.getByRole("link", { name: /Prompts/ })).toHaveAttribute("aria-current", "page");
});

it("administrador libera para os membros só depois de confirmar, e o menu é avisado", async () => {
  const heard = vi.fn();
  window.addEventListener(LOOKS_ACCESS_EVENT, heard);
  await open("/looks/galeria");
  const notice = within(screen.getByTestId("looks-notice"));
  expect(notice.getByText(/Em construção, visível só para você\./)).toBeInTheDocument();
  expect(notice.getByRole("button", { name: "Só eu" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(notice.getByRole("button", { name: "Todos os membros" }));
  expect(api.setAudience).not.toHaveBeenCalled();
  fireEvent.click(notice.getByRole("button", { name: "Cancelar" }));
  fireEvent.click(notice.getByRole("button", { name: "Todos os membros" }));
  fireEvent.click(notice.getByRole("button", { name: "Liberar para os membros" }));
  await flush();
  expect(api.setAudience).toHaveBeenCalledWith("members");
  expect(notice.getByText(/Em construção, liberada para todos os membros\./)).toBeInTheDocument();
  expect(notice.getByRole("button", { name: "Todos os membros" })).toHaveAttribute("aria-pressed", "true");
  expect(heard).toHaveBeenCalledTimes(1);
  expect((await looksAccess()).open).toBe(true); // o menu lê a resposta nova sem perguntar de novo ao servidor
  expect(api.status).toHaveBeenCalledTimes(1);

  api.setAudience.mockResolvedValue({ ok: true, audience: "admin" });
  fireEvent.click(notice.getByRole("button", { name: "Só eu" }));
  await flush();
  expect(api.setAudience).toHaveBeenLastCalledWith("admin");
  expect((await looksAccess()).open).toBe(false);
  window.removeEventListener(LOOKS_ACCESS_EVENT, heard);
});

it("membro com a tela liberada não vê a escolha de quem usa e pode mandar feedback", async () => {
  api.status.mockResolvedValue({ can_view: true, admin: false, open: true });
  const asked = vi.fn();
  window.addEventListener("cg-abrir-sugestao", asked);
  await open("/looks");
  const notice = within(screen.getByTestId("looks-notice"));
  expect(notice.getByText(/Esta função está em construção\./)).toBeInTheDocument();
  expect(notice.queryByRole("button", { name: "Todos os membros" })).toBeNull();
  fireEvent.click(notice.getByRole("button", { name: "conte pra gente" }));
  expect(asked).toHaveBeenCalledTimes(1);
  window.removeEventListener("cg-abrir-sugestao", asked);
});

it("as poses da última vez voltam marcadas", async () => {
  const first = await open("/looks/prompts");
  fireEvent.click(screen.getByRole("button", { name: "Usar caminhada" }));
  first.unmount();
  await open("/looks");
  expect(screen.getByTestId("flow")).toHaveTextContent("poses espelho-zoom,giro,caminhada");
});

it("mostra a política de imagens ao entrar e guarda o aceite desta conta", async () => {
  const view = await open("/looks");
  const policy = screen.getByTestId("looks-policy");
  expect(policy).toHaveTextContent("é contra a política do ClipGringa usar imagens de terceiros");
  expect(policy).toHaveTextContent("Cada usuário é responsável pelos atos das suas contas.");
  fireEvent.click(within(policy).getByRole("button", { name: "Li e aceito" }));
  expect(screen.queryByTestId("looks-policy")).toBeNull();
  expect(window.localStorage.getItem("cg-looks-politica-de-imagens:u1")).toBe("1");
  view.unmount();
  await open("/looks/vitrine");
  expect(screen.queryByTestId("looks-policy")).toBeNull();
});

it("o passo a passo abre sozinho na primeira visita, anda pelos cinco passos e não volta a abrir", async () => {
  window.localStorage.removeItem("cg-looks-guia-visto");
  const view = await open("/looks");
  const guide = () => screen.getByTestId("looks-guide");
  expect(within(guide()).getByRole("heading", { name: "Como usar o Looks, passo 1 de 5" })).toBeInTheDocument();
  expect(within(guide()).getByText("Solte a foto do produto")).toBeInTheDocument();
  expect(within(guide()).queryByRole("button", { name: "Voltar" })).toBeNull();
  for (const title of ["Espere o Flow criar os vídeos", "Confira e corte o que ficou ruim", "Monte o lote de postagem", "Leve para o celular e poste"]) {
    fireEvent.click(within(guide()).getByRole("button", { name: "Próximo" }));
    expect(within(guide()).getByText(title)).toBeInTheDocument();
  }
  expect(within(guide()).getByRole("heading", { name: "Como usar o Looks, passo 5 de 5" })).toBeInTheDocument();
  fireEvent.click(within(guide()).getByRole("button", { name: "Voltar" }));
  expect(within(guide()).getByText("Monte o lote de postagem")).toBeInTheDocument();
  fireEvent.click(within(guide()).getByRole("button", { name: "Próximo" }));
  fireEvent.click(within(guide()).getByRole("button", { name: "Entendi" }));
  expect(screen.queryByTestId("looks-guide")).toBeNull();
  expect(window.localStorage.getItem("cg-looks-guia-visto")).toBe("1");

  view.unmount();
  await open("/looks/galeria");
  expect(screen.queryByTestId("looks-guide")).toBeNull();
});

it("o botão Como usar reabre o passo a passo em qualquer página, e cada passo leva à página dele", async () => {
  await open("/looks/vitrine");
  expect(screen.queryByTestId("looks-guide")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Como usar o Looks" }));
  const guide = screen.getByTestId("looks-guide");
  for (let i = 0; i < 3; i++) fireEvent.click(within(guide).getByRole("button", { name: "Próximo" }));
  fireEvent.click(within(guide).getByRole("button", { name: "Abrir a Postagem" }));
  expect(nav.push).toHaveBeenCalledWith("/looks/postagem");
  expect(screen.queryByTestId("looks-guide")).toBeNull();
});

it("para o membro, o passo a passo espera o tutorial de entrada da conta terminar", async () => {
  window.localStorage.removeItem("cg-looks-guia-visto");
  api.status.mockResolvedValue({ can_view: true, admin: false, open: true });
  const view = await open("/looks");
  expect(screen.queryByTestId("looks-guide")).toBeNull();   // o tutorial de entrada ainda não foi visto
  view.unmount();

  window.localStorage.setItem("gv-setup-tutorial-done", "1");
  await open("/looks");
  expect(screen.getByTestId("looks-guide")).toBeInTheDocument();
  fireEvent.click(within(screen.getByTestId("looks-guide")).getByRole("button", { name: "Pular" }));
  expect(screen.queryByTestId("looks-guide")).toBeNull();
  expect(window.localStorage.getItem("cg-looks-guia-visto")).toBe("1");
});

it("com um lote aberto, o topo da página sai da frente no celular e volta ao trocar de página", async () => {
  const view = await open("/looks/postagem");
  const header = screen.getByRole("banner");
  const pages = screen.getByRole("navigation", { name: "Páginas do Looks com IA" });
  expect(header.className).not.toContain("max-sm:hidden");
  expect(within(header).getByRole("button", { name: "Como usar o Looks" })).toBeInTheDocument();   // o botão fica no cabeçalho
  fireEvent.click(screen.getByRole("button", { name: "Abrir lote" }));
  expect(header.className).toContain("max-sm:hidden");
  expect(pages.className).toContain("max-sm:hidden");
  expect(screen.getByTestId("looks-notice").parentElement?.className).toContain("max-sm:hidden");

  nav.path = "/looks/galeria";
  view.rerender(<LooksFrame><Child /></LooksFrame>);
  await flush();
  expect(screen.getByRole("banner").className).not.toContain("max-sm:hidden");
});
