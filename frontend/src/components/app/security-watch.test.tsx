import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SecurityWatch, automationSignal, looksAutomated } from "./security-watch";

afterEach(() => vi.unstubAllGlobals());

type State = { strikes: number; blocked: boolean; acknowledged?: boolean };

/** Servidor de mentira: `status` é o que a conta tem ao abrir; `reports` são as respostas a cada ocorrência. */
function stub({ status = { strikes: 0, blocked: false }, reports = [] as State[] }: { status?: State; reports?: State[] } = {}) {
  let i = 0;
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(String(url));
    if (String(url).includes("/status")) return new Response(JSON.stringify({ limit: 2, acknowledged: false, ...status }));
    if (String(url).includes("/ack")) return new Response(JSON.stringify({ ok: true, strikes: 1, blocked: false, limit: 2, acknowledged: true }));
    const next = reports[Math.min(i, reports.length - 1)]; i += 1;
    return new Response(JSON.stringify({ ok: true, limit: 2, acknowledged: false, ...next }));
  }));
  return calls;
}

it("1ª ocorrência abre o aviso, que só fecha em Entendido; a 2ª bloqueia e manda falar com o administrador", async () => {
  const calls = stub({ reports: [{ strikes: 1, blocked: false }, { strikes: 2, blocked: true }] });
  render(<SecurityWatch enabled />);
  fireEvent.keyDown(document, { key: "F12" });

  const aviso = await screen.findByRole("alertdialog", { name: "Aviso de segurança" });
  expect(aviso).toHaveTextContent("Atitudes suspeitas podem bloquear o seu acesso à ferramenta");
  expect(aviso).toHaveTextContent("Se acontecer de novo, a sua conta será bloqueada");
  // Esc e clique fora não fecham: a pessoa precisa apertar o botão.
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(aviso);
  expect(screen.getByTestId("security-warn")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  await waitFor(() => expect(screen.queryByTestId("security-warn")).toBeNull());
  expect(calls.some((url) => url.includes("/api/security/ack"))).toBe(true);

  fireEvent.keyDown(document, { key: "u", ctrlKey: true });
  const block = await screen.findByTestId("security-block");
  expect(block).toHaveTextContent("o seu acesso foi bloqueado");
  expect(screen.getByRole("link", { name: /Falar com o administrador/ })).toHaveAttribute("href", expect.stringContaining("5511913142143"));
});

it("aviso novo, depois de o administrador zerar o anterior, aparece mesmo com o primeiro já fechado nesta tela", async () => {
  stub({ reports: [{ strikes: 1, blocked: false }, { strikes: 1, blocked: false, acknowledged: false }] });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<SecurityWatch enabled />);
    fireEvent.keyDown(document, { key: "F12" });
    fireEvent.click(await screen.findByRole("button", { name: "Entendido" }));
    await waitFor(() => expect(screen.queryByTestId("security-warn")).toBeNull());
    vi.advanceTimersByTime(4000); // passa a trava de 3 s para o mesmo tipo de ocorrência
    fireEvent.keyDown(document, { key: "F12" });
    expect(await screen.findByTestId("security-warn")).toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

it("aviso que a pessoa ainda não confirmou volta ao abrir a tela", async () => {
  stub({ status: { strikes: 1, blocked: false, acknowledged: false } });
  render(<SecurityWatch enabled />);
  expect(await screen.findByTestId("security-warn")).toBeInTheDocument();
});

it("aviso já confirmado não volta", async () => {
  const calls = stub({ status: { strikes: 1, blocked: false, acknowledged: true } });
  render(<SecurityWatch enabled />);
  await waitFor(() => expect(calls.some((url) => url.includes("/status"))).toBe(true));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByTestId("security-warn")).toBeNull();
});

it("botão direito sozinho não abre o aviso", async () => {
  const calls = stub({ reports: [{ strikes: 0, blocked: false }] });
  render(<SecurityWatch enabled />);
  fireEvent.contextMenu(document.body);
  await waitFor(() => expect(calls.some((url) => url.includes("/report"))).toBe(true));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByTestId("security-warn")).toBeNull();
});

it("conta já bloqueada no servidor mostra o bloqueio ao abrir", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ strikes: 2, blocked: true, limit: 2 }))));
  render(<SecurityWatch enabled />);
  await waitFor(() => expect(screen.getByTestId("security-block")).toBeInTheDocument());
});

it("administrador (enabled=false) nunca é avisado nem bloqueado", () => {
  stub({ reports: [{ strikes: 2, blocked: true }] });
  render(<SecurityWatch enabled={false} />);
  fireEvent.keyDown(document, { key: "F12" });
  expect(screen.queryByTestId("security-block")).toBeNull();
});

it("reconhece navegador automatizado", () => {
  expect(looksAutomated({ webdriver: true, userAgent: "x" })).toBe(true);
  expect(looksAutomated({ userAgent: "Mozilla HeadlessChrome/120" })).toBe(true);
  expect(looksAutomated({ webdriver: false, userAgent: "Mozilla/5.0 Chrome" })).toBe(false);
});

it("reconhece as marcas de ferramentas de automação e de agentes de IA na página", () => {
  const person = { webdriver: false, userAgent: "Mozilla/5.0 Chrome/131" };
  const page = (found: boolean) => ({ querySelector: () => (found ? ({} as Element) : null) });
  expect(automationSignal(person, {}, page(false))).toBe("");
  expect(automationSignal(person, { __selenium_unwrapped: true }, page(false))).toBe("ferramenta de automação na página");
  expect(automationSignal(person, { callPhantom: () => undefined }, page(false))).toBe("ferramenta de automação na página");
  // Agentes de IA que navegam sozinhos desenham marcações por cima dos botões.
  expect(automationSignal(person, {}, page(true))).toBe("agente de IA marcando a tela");
  expect(automationSignal({ webdriver: true }, {}, page(false))).toBe("navegador controlado por automação");
});
