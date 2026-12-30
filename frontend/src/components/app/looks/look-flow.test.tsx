import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const api = vi.hoisted(() => ({ startRun: vi.fn(), image: vi.fn(async () => "data:image/jpeg;base64,AAAA"), push: vi.fn(), addProduct: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn(), describe: vi.fn(), person: vi.fn() }));
vi.mock("@/lib/looks-api", async (original) => ({
  ...(await original<typeof import("@/lib/looks-api")>()),
  looksApi: { startRun: api.startRun, addProduct: api.addProduct, updateProduct: api.updateProduct, deleteProduct: api.deleteProduct }, productImageData: api.image, describeLook: api.describe, describePerson: api.person,
}));
vi.mock("@/lib/influencer-models", async (original) => ({ ...(await original<typeof import("@/lib/influencer-models")>()), fileToDataUrl: async () => "data:image/jpeg;base64,AVATAR" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/flow-push", () => ({ pushFlowPackage: api.push }));
const flowAccount = vi.hoisted(() => ({ credits: 100 as number | null, plan: "Ultra" as string | null }));
vi.mock("@/hooks/use-flow-connection", () => ({ useFlowConnection: () => ({ state: "connected", account: { plan: flowAccount.plan, credits: flowAccount.credits, seenAt: 1 } }) }));
vi.mock("@/components/app/flow-run-panel", () => ({ FlowRunPanel: () => <div data-testid="run-panel" /> }));

import { toast } from "sonner";
import { LookFlow } from "./look-flow";

const products = [
  { id: "p1", name: "Conjunto rosa", code: "111", link: "", influencer: "Camila", look: "pink set", created_at: null },
  { id: "p2", name: "Vestido vermelho", code: "222", link: "", influencer: "", look: "red dress", created_at: null },
];
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const progress = (data: unknown) => act(async () => { window.dispatchEvent(new MessageEvent("message", { source: window, data: { source: "clipgringa-flow", type: "progress", data } })); await Promise.resolve(); });
const onResults = vi.fn();
const onOpenGallery = vi.fn();
const noop = () => undefined;

function open(poses = ["espelho-zoom", "giro"]) {
  render(<LookFlow products={products} poses={poses} onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onResults.mockReset(); onOpenGallery.mockReset();
  window.localStorage.clear();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:foto"), revokeObjectURL: vi.fn() });
  api.deleteProduct.mockReset().mockResolvedValue({ ok: true });
  api.addProduct.mockReset(); api.updateProduct.mockReset().mockResolvedValue({ product: {} }); api.describe.mockReset().mockResolvedValue(""); api.person.mockReset().mockResolvedValue("");
  api.push.mockReset().mockResolvedValue(true);
  api.startRun.mockReset().mockImplementation(async (productId: string) => productId === "p1"
    ? { id: "aaaaaaaa-0000-0000-0000-000000000001", package: "Look aaaaaaaa Conjunto rosa com Camila" }
    : { id: "bbbbbbbb-0000-0000-0000-000000000002", package: "Look bbbbbbbb Vestido vermelho com Camila" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("a influencer e as poses já vêm escolhidas: basta marcar o produto para o envio ficar liberado", async () => {
  open();
  const send = screen.getByRole("button", { name: "Enviar ao Flow" });
  expect(send).toBeDisabled();
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("Marque pelo menos um produto.");
  expect(screen.getByRole("radio", { name: "Camila" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  expect(send).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Usar Vestido vermelho" }));
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("2 produtos com 2 poses: 4 vídeos, cerca de 0 créditos");
});

it("foto solta no fluxo entra na vitrine sem formulário, já marcada, e a roupa é lida em segundo plano", async () => {
  const saved = { id: "p9", name: "Produto 1", code: "", link: "", influencer: "", look: "", created_at: null };
  api.addProduct.mockResolvedValue({ product: saved });
  api.describe.mockResolvedValue("red crop top and white shorts");
  api.startRun.mockResolvedValue({ id: "cccccccc-0000-0000-0000-000000000003", package: "Look cccccccc Produto 1 com Camila" });
  const changed = vi.fn();
  const view = render(<LookFlow products={[]} poses={["giro"]} onTogglePose={noop} onProductsChanged={changed} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("Adicione a foto de um produto para começar.");
  expect(screen.getByTestId("looks-drop")).toHaveTextContent("Escolher as fotos dos produtos");

  const photo = new File(["x"], "IMG_2031.jpg", { type: "image/jpeg" });
  fireEvent.drop(screen.getByTestId("looks-step-product"), { dataTransfer: { files: [photo, new File(["x"], "nota.pdf", { type: "application/pdf" })] } });
  expect(screen.getByTestId("looks-uploading")).toBeInTheDocument();
  await flush();
  // Nome de câmera não vira nome de produto: vai vazio e o servidor chama de "Produto 1".
  expect(api.addProduct).toHaveBeenCalledTimes(1);
  expect(api.addProduct).toHaveBeenCalledWith({ image: photo, name: "", code: "", link: "", influencer: "", look: "" });
  expect(api.updateProduct).toHaveBeenCalledWith("p9", { look: "red crop top and white shorts" });
  expect(changed).toHaveBeenCalled();
  expect(screen.queryByTestId("looks-uploading")).toBeNull();

  // A vitrine recarrega com o produto novo, que já está marcado: é só enviar.
  view.rerender(<LookFlow products={[saved]} poses={["giro"]} onTogglePose={noop} onProductsChanged={changed} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  expect(screen.getByRole("button", { name: "Tirar Produto 1" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("1 produto com 1 pose: 1 vídeo");
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  // A lista ainda não trazia a descrição, mas a leitura já tinha terminado: ela vai no prompt.
  expect(JSON.parse(api.push.mock.calls[0][0] as string).videos[0].scenes[0].imagePrompt).toContain("red crop top and white shorts");
});

it("colar com Ctrl+V só vale na página do fluxo, arquivo que não é foto avisa, e erro do servidor aparece", async () => {
  api.addProduct.mockRejectedValue(new Error("A vitrine chegou ao limite de 100 produtos. Apague os que não usa mais."));
  const paste = (files: File[]) => act(async () => { const event = new Event("paste", { bubbles: true, cancelable: true }); Object.assign(event, { clipboardData: { files } }); window.dispatchEvent(event); await Promise.resolve(); });
  const view = render(<LookFlow products={products} poses={["giro"]} active={false} onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  await paste([new File(["x"], "image.png", { type: "image/png" })]);
  expect(api.addProduct).not.toHaveBeenCalled();
  view.rerender(<LookFlow products={products} poses={["giro"]} active onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  await paste([new File(["x"], "image.png", { type: "image/png" })]);
  await flush();
  expect(api.addProduct).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith("A vitrine chegou ao limite de 100 produtos. Apague os que não usa mais.");
  fireEvent.change(screen.getByLabelText("Fotos dos produtos"), { target: { files: [new File(["x"], "nota.pdf", { type: "application/pdf" })] } });
  expect(toast.error).toHaveBeenLastCalledWith("Envie as fotos em PNG, JPG ou WebP.");
});

it("vitrine com um produto só: ele já vem marcado, e desmarcar continua valendo", async () => {
  render(<LookFlow products={[products[0]]} poses={["giro"]} onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  expect(screen.getByRole("button", { name: "Enviar ao Flow" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Tirar Conjunto rosa" }));
  expect(screen.getByRole("button", { name: "Usar Conjunto rosa" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enviar ao Flow" })).toBeDisabled();
});

it("lembra a influencer da última vez, e o pedido da Vitrine já chega com o produto marcado", async () => {
  open();
  fireEvent.click(screen.getByRole("radio", { name: "Bruna" }));
  cleanup();
  render(<LookFlow products={products} poses={["giro"]} pickRequest={{ id: "p2", n: 1 }} onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  expect(screen.getByRole("radio", { name: "Bruna" })).toBeChecked();
  expect(screen.getByRole("button", { name: "Tirar Vestido vermelho" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(api.startRun).toHaveBeenCalledWith("p2", "Bruna", ["Giro completo"]);
});

it("manda um produto por vez: o segundo só vai quando a extensão diz que o primeiro terminou", async () => {
  open();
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
  expect(within(rows()[0]).getByText("Esperando o seu clique no Flow")).toBeInTheDocument();   // até clicar em Começar no Flow
  expect(within(rows()[1]).getByText("Na fila")).toBeInTheDocument();
  expect(screen.getByTestId("run-panel")).toBeInTheDocument();

  // Andamento de outro pacote (de outra tela) não mexe na fila.
  await progress({ running: false, jobs: [{ file: "Video01_Cena01.mp4", done: true, error: "" }] });
  expect(api.startRun).toHaveBeenCalledTimes(1);
  // Ainda gerando: mostra a conta e segura o próximo.
  await progress({ running: true, jobs: [{ file: "Look_aaaaaaaa_01_espelho-zoom.mp4", done: true, error: "" }, { file: "Look_aaaaaaaa_02_giro.mp4", done: false, error: "" }] });
  expect(within(rows()[0]).getByText(/1 de 2 vídeos prontos/)).toBeInTheDocument();
  expect(within(rows()[0]).getByText("Gerando no Flow")).toBeInTheDocument();
  expect(api.startRun).toHaveBeenCalledTimes(1);
  // Terminou: marca pronto, avisa a galeria e manda o próximo.
  await progress({ running: false, jobs: [{ file: "Look_aaaaaaaa_01_espelho-zoom.mp4", done: true, error: "" }, { file: "Look_aaaaaaaa_02_giro.mp4", done: true, error: "" }] });
  expect(within(rows()[0]).getByText("Pronto")).toBeInTheDocument();
  expect(onResults).toHaveBeenCalledTimes(1);
  fireEvent.click(within(rows()[0]).getByRole("button", { name: "Ver na Galeria" }));
  expect(onOpenGallery).toHaveBeenCalledTimes(1);
  await act(async () => { vi.advanceTimersByTime(2600); });
  await flush();
  expect(api.startRun).toHaveBeenCalledTimes(2);
  expect(api.startRun).toHaveBeenLastCalledWith("p2", "Camila", ["Selfie no espelho com zoom", "Giro completo"]);
  expect(within(rows()[1]).getByText("Esperando o seu clique no Flow")).toBeInTheDocument();
});

it("sem a extensão: para a fila, explica e deixa o resto esperando", async () => {
  api.push.mockResolvedValue(false);
  open();
  fireEvent.click(screen.getByRole("button", { name: "Selecionar todos (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  const rows = screen.getAllByTestId("looks-queue-item");
  expect(within(rows[0]).getByText("Parou")).toBeInTheDocument();
  expect(within(rows[0]).getByText(/Não encontrei a extensão do Flow/)).toBeInTheDocument();
  expect(within(rows[0]).getByRole("link", { name: "Conectar ao Flow" })).toHaveAttribute("href", "/conectar-flow");
  expect(within(rows[1]).getByText("Na fila")).toBeInTheDocument();
  expect(api.startRun).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Continuar a fila" })).toBeInTheDocument();
});

it("cena que falhou no Flow aparece no produto, e erro do servidor para a fila com a mensagem dele", async () => {
  open(["giro"]);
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
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(screen.getByText("Não encontrei esse produto na vitrine.")).toBeInTheDocument();
  expect(api.push).toHaveBeenCalledTimes(1);
});

it("influencer descrita à mão entra no prompt, e o link leva para dar nome e ID na Vitrine", async () => {
  const openShowcase = vi.fn();
  render(<LookFlow products={products} poses={["giro"]} onTogglePose={noop} onProductsChanged={noop} onOpenShowcase={openShowcase} onOpenGallery={onOpenGallery} onResults={onResults} />);
  fireEvent.click(screen.getByRole("button", { name: "Dar nome e ID na Vitrine" }));
  expect(openShowcase).toHaveBeenCalled();
  cleanup();

  open(["giro"]);
  fireEvent.click(screen.getByRole("button", { name: "Usar Vestido vermelho" }));
  fireEvent.click(screen.getByRole("radio", { name: "Outra" }));
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("Descreva a influencer.");
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Naty" } });
  fireEvent.change(screen.getByLabelText("Como ela é"), { target: { value: "mulher brasileira, 27 anos, cabelo ruivo comprido" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(api.startRun).toHaveBeenCalledWith("p2", "Naty", ["Giro completo"]);
  expect(JSON.parse(api.push.mock.calls[0][0] as string).videos[0].scenes[0].imagePrompt).toContain("mulher brasileira, 27 anos, cabelo ruivo comprido");
});

it("pode subir a foto do avatar em Outra: a foto vira o rosto e a IA escreve o Como ela é", async () => {
  api.person.mockResolvedValue("brazilian woman, 27 years old, long red hair");
  open();
  fireEvent.click(screen.getByRole("radio", { name: "Outra" }));
  expect(screen.getByTestId("looks-avatar-add")).toHaveTextContent("Enviar foto");
  const photo = new File(["x"], "avatar.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText("Foto do avatar"), { target: { files: [photo] } });
  await flush();
  expect(screen.getByAltText("Foto do avatar")).toHaveAttribute("src", "data:image/jpeg;base64,AVATAR");
  expect(screen.getByLabelText("Como ela é")).toHaveValue("brazilian woman, 27 years old, long red hair");
  expect(screen.getByRole("radio", { name: "Outra" })).toBeChecked();
  // A foto e a descrição ficam lembradas para a próxima vez.
  expect(JSON.parse(window.localStorage.getItem("cg-looks-influencer") || "{}")).toMatchObject({ id: "outra", look: "brazilian woman, 27 years old, long red hair", photo: "data:image/jpeg;base64,AVATAR" });
});

it("o X do cartão apaga a foto depois de confirmar, e a foto apagada sai do envio", async () => {
  const changed = vi.fn();
  render(<LookFlow products={products} poses={["giro"]} onTogglePose={noop} onProductsChanged={changed} onOpenShowcase={noop} onOpenGallery={onOpenGallery} onResults={onResults} />);
  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  expect(screen.getByRole("button", { name: "Enviar ao Flow" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Apagar a foto Conjunto rosa" }));
  const ask = screen.getByRole("group", { name: "Apagar a foto Conjunto rosa?" });
  expect(within(ask).getByText("Apagar esta foto? Ela sai da Vitrine também.")).toBeInTheDocument();
  expect(api.deleteProduct).not.toHaveBeenCalled();            // o X sozinho não apaga
  fireEvent.click(within(ask).getByRole("button", { name: "Manter" }));
  expect(screen.queryByRole("group", { name: "Apagar a foto Conjunto rosa?" })).toBeNull();
  expect(screen.getByRole("button", { name: "Tirar Conjunto rosa" })).toBeInTheDocument();   // continua marcada

  fireEvent.click(screen.getByRole("button", { name: "Apagar a foto Conjunto rosa" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Apagar a foto Conjunto rosa?" })).getByRole("button", { name: "Apagar" }));
  await flush();
  expect(api.deleteProduct).toHaveBeenCalledWith("p1");
  expect(toast.success).toHaveBeenCalledWith("Foto apagada");
  expect(changed).toHaveBeenCalled();
  expect(screen.getByTestId("looks-summary")).toHaveTextContent("Marque pelo menos um produto.");   // saiu do envio
});

it("se o servidor não apagar, a foto fica e o erro aparece; foto na fila de envio não tem o X", async () => {
  api.deleteProduct.mockRejectedValueOnce(new Error("Não encontrei esse produto."));
  open(["giro"]);
  fireEvent.click(screen.getByRole("button", { name: "Apagar a foto Vestido vermelho" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Apagar a foto Vestido vermelho?" })).getByRole("button", { name: "Apagar" }));
  await flush();
  expect(toast.error).toHaveBeenCalledWith("Não encontrei esse produto.");
  expect(screen.getByRole("group", { name: "Apagar a foto Vestido vermelho?" })).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("group", { name: "Apagar a foto Vestido vermelho?" })).getByRole("button", { name: "Manter" }));

  fireEvent.click(screen.getByRole("button", { name: "Usar Conjunto rosa" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar ao Flow" }));
  await flush();
  expect(screen.queryByRole("button", { name: "Apagar a foto Conjunto rosa" })).toBeNull();      // está sendo enviada
  expect(screen.getByRole("button", { name: "Apagar a foto Vestido vermelho" })).toBeInTheDocument();
});

it("avisa o que clicar no Flow depois do envio e alerta quando a conta do Flow tem pouco crédito", async () => {
  flowAccount.credits = 0; flowAccount.plan = null;
  window.localStorage.clear();
  api.startRun.mockResolvedValue({ id: "abcdefgh12345678", name: "Look abcdefgh Conjunto rosa com Camila" });
  api.push.mockResolvedValue(true);
  open();
  await flush();
  fireEvent.click(screen.getAllByTestId("looks-pick")[0]);
  expect(screen.getByTestId("looks-low-credits")).toHaveTextContent(/mostra 0 créditos e este envio pede cerca de \d+/);
  fireEvent.click(screen.getByRole("button", { name: /Enviar ao Flow/ }));
  await flush(); await flush();
  expect(await screen.findByText(/Agora, na aba do Flow: abra “Projetos”, clique em “Novo projeto” e depois em “Começar”/)).toBeTruthy();
  // a extensão guardou o pacote mas ninguém clicou em Começar: a fila não diz "gerando"
  await progress({ at: Date.now(), running: false, total: 2, done: 0, errors: 0, phase: "", now: "", current: null, startedAt: 0, jobStartedAt: 0, dur: {}, jobs: [{ key: "0-0", vi: 0, si: 0, file: "Look_abcdefgh_01.mp4", done: false, error: "" }] });
  expect(screen.getByText("Esperando o seu clique no Flow")).toBeTruthy();
  expect(screen.getByText(/Agora, na aba do Flow/)).toBeTruthy();
  flowAccount.credits = 100; flowAccount.plan = "Ultra";
});

it("com crédito suficiente não mostra o alerta", async () => {
  flowAccount.credits = 100000;
  open();
  await flush();
  fireEvent.click(screen.getAllByTestId("looks-pick")[0]);
  expect(screen.queryByTestId("looks-low-credits")).toBeNull();
  flowAccount.credits = 100;
});
