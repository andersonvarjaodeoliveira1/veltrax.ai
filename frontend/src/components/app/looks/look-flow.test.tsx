import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const api = vi.hoisted(() => ({ startRun: vi.fn(), image: vi.fn(async () => "data:image/jpeg;base64,AAAA"), push: vi.fn() }));
vi.mock("@/lib/looks-api", async (original) => ({
  ...(await original<typeof import("@/lib/looks-api")>()),
  looksApi: { startRun: api.startRun }, productImageData: api.image,
}));
vi.mock("@/lib/flow-push", () => ({ pushFlowPackage: api.push }));
vi.mock("@/hooks/use-flow-connection", () => ({ useFlowConnection: () => ({ state: "connected", account: { plan: "Ultra", credits: 100, seenAt: 1 } }) }));
vi.mock("@/components/app/flow-run-panel", () => ({ FlowRunPanel: () => <div data-testid="run-panel" /> }));

import { LookFlow } from "./look-flow";

const products = [
  { id: "p1", name: "Conjunto rosa", code: "111", link: "", influencer: "Camila", look: "pink set", created_at: null },
  { id: "p2", name: "Vestido vermelho", code: "222", link: "", influencer: "", look: "red dress", created_at: null },
];
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const progress = (data: unknown) => act(async () => { window.dispatchEvent(new MessageEvent("message", { source: window, data: { source: "clipgringa-flow", type: "progress", data } })); await Promise.resolve(); });
const onResults = vi.fn();

function open(poses = ["espelho-zoom", "giro"]) {
  render(<LookFlow products={products} poses={poses} onTogglePose={() => undefined} onOpenShowcase={() => undefined} onResults={onResults} />);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onResults.mockReset();
  api.push.mockReset().mockResolvedValue(true);
  api.startRun.mockReset().mockImplementation(async (productId: string) => productId === "p1"
    ? { id: "aaaaaaaa-0000-0000-0000-000000000001", package: "Look aaaaaaaa Conjunto rosa com Camila" }
    : { id: "bbbbbbbb-0000-0000-0000-000000000002", package: "Look bbbbbbbb Vestido vermelho com Camila" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("só libera o envio com influencer, produto e pose, e mostra quantos vídeos saem", async () => {
  open();
  const send = screen.getByRole("button", { name: "Enviar ao Flow" });
  expect(send).toBeDisabled();
  expect(screen.getByText("Escolha a influencer.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "p-camila" } });
  expect(screen.getByText("Marque pelo menos um produto.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  fireEvent.click(screen.getByRole("button", { name: "Usar Vestido vermelho" }));
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("2 produtos com 2 poses: 4 vídeos, cerca de 0 créditos");
  expect(send).toBeEnabled();
});

it("manda um produto por vez: o segundo só vai quando a extensão diz que o primeiro terminou", async () => {
  open();
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "p-camila" } });
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();

  expect(api.startRun).toHaveBeenCalledTimes(1);
  expect(api.startRun).toHaveBeenCalledWith("p1", "Camila", ["Selfie no espelho com zoom", "Giro completo"]);
  const [raw, label] = api.push.mock.calls[0] as [string, string];
  expect(label).toBe("Look aaaaaaaa Conjunto rosa com Camila");
  const pkg = JSON.parse(raw);
  expect(pkg).toMatchObject({ app: "clipgringa-flow", attachProduct: true, productImage: "data:image/jpeg;base64,AAAA", flowModel: "[Lower Priority]" });
  expect(pkg.videos[0].scenes.map((scene: { file: string }) => scene.file)).toEqual(["Look_aaaaaaaa_01_espelho-zoom.mp4", "Look_aaaaaaaa_02_giro.mp4"]);

  const rows = () => screen.getAllByTestId("looks-queue-item");
  expect(within(rows()[0]).getByText("Gerando no Flow")).toBeInTheDocument();
  expect(within(rows()[1]).getByText("Na fila")).toBeInTheDocument();
  expect(screen.getByTestId("run-panel")).toBeInTheDocument();

  // Andamento de outro pacote (de outra tela) não mexe na fila.
  await progress({ running: false, jobs: [{ file: "Video01_Cena01.mp4", done: true, error: "" }] });
  expect(api.startRun).toHaveBeenCalledTimes(1);
  // Ainda gerando: mostra a conta e segura o próximo.
  await progress({ running: true, jobs: [{ file: "Look_aaaaaaaa_01_espelho-zoom.mp4", done: true, error: "" }, { file: "Look_aaaaaaaa_02_giro.mp4", done: false, error: "" }] });
  expect(within(rows()[0]).getByText(/1 de 2 vídeos prontos/)).toBeInTheDocument();
  expect(api.startRun).toHaveBeenCalledTimes(1);
  // Terminou: marca pronto, avisa a galeria e manda o próximo.
  await progress({ running: false, jobs: [{ file: "Look_aaaaaaaa_01_espelho-zoom.mp4", done: true, error: "" }, { file: "Look_aaaaaaaa_02_giro.mp4", done: true, error: "" }] });
  expect(within(rows()[0]).getByText("Pronto")).toBeInTheDocument();
  expect(onResults).toHaveBeenCalledTimes(1);
  await act(async () => { vi.advanceTimersByTime(2600); });
  await flush();
  expect(api.startRun).toHaveBeenCalledTimes(2);
  expect(api.startRun).toHaveBeenLastCalledWith("p2", "Camila", ["Selfie no espelho com zoom", "Giro completo"]);
  expect(within(rows()[1]).getByText("Gerando no Flow")).toBeInTheDocument();
});

it("sem a extensão: para a fila, explica e deixa o resto esperando", async () => {
  api.push.mockResolvedValue(false);
  open();
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "p-camila" } });
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  const rows = screen.getAllByTestId("looks-queue-item");
  expect(within(rows[0]).getByText("Parou")).toBeInTheDocument();
  expect(within(rows[0]).getByText(/Não encontrei a extensão do Flow/)).toBeInTheDocument();
  expect(within(rows[1]).getByText("Na fila")).toBeInTheDocument();
  expect(api.startRun).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Continuar a fila" })).toBeInTheDocument();
});

it("cena que falhou no Flow aparece no produto, e erro do servidor para a fila com a mensagem dele", async () => {
  open(["giro"]);
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "p-camila" } });
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  await progress({ running: false, jobs: [{ file: "Look_aaaaaaaa_01_giro.mp4", done: false, error: "O Flow recusou o prompt" }] });
  const row = screen.getByTestId("looks-queue-item");
  expect(within(row).getByText("Parou")).toBeInTheDocument();
  expect(within(row).getByText(/1 cena falhou no Flow/)).toBeInTheDocument();

  cleanup();
  api.startRun.mockRejectedValue(new Error("Não encontrei esse produto na vitrine."));
  open(["giro"]);
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "p-camila" } });
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(screen.getByText("Não encontrei esse produto na vitrine.")).toBeInTheDocument();
  expect(api.push).toHaveBeenCalledTimes(1);
});

it("influencer descrita à mão entra no prompt, e vitrine vazia leva para a Vitrine", async () => {
  const openShowcase = vi.fn();
  render(<LookFlow products={[]} poses={["giro"]} onTogglePose={() => undefined} onOpenShowcase={openShowcase} onResults={onResults} />);
  fireEvent.click(screen.getByRole("button", { name: "Abrir a Vitrine" }));
  expect(openShowcase).toHaveBeenCalled();
  cleanup();

  open(["giro"]);
  fireEvent.change(screen.getByLabelText("Influencer"), { target: { value: "outra" } });
  expect(screen.getByText("Escolha a influencer.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Naty" } });
  fireEvent.change(screen.getByLabelText("Como ela é (em inglês)"), { target: { value: "Brazilian woman, 27, long red hair" } });
  fireEvent.click(screen.getByRole("button", { name: "Usar Vestido vermelho" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(api.startRun).toHaveBeenCalledWith("p2", "Naty", ["Giro completo"]);
  expect(JSON.parse(api.push.mock.calls[0][0] as string).videos[0].scenes[0].imagePrompt).toContain("Brazilian woman, 27, long red hair");
});
