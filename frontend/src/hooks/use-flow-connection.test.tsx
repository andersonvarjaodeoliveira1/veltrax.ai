import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { useFlowConnection } from "./use-flow-connection";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function sayFlow(payload: Record<string, unknown>) {
  window.dispatchEvent(new MessageEvent("message", { data: { source: "clipgringa-flow", type: "status", ...payload } }));
}

describe("useFlowConnection avisa a troca de conta do Flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("mostra o aviso quando o servidor passa a vez para outra conta", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === "/api/flow/status") return Promise.resolve(json({ ok: true, active_id: "acc-b", switched: true }));
      if (url === "/api/flow/accounts") {
        return Promise.resolve(json({ accounts: [{ id: "acc-b", label: "Conta do trabalho", authuser: 1 }], active_id: "acc-b", needs_switch: false }));
      }
      return Promise.resolve(json({}));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderHook(() => useFlowConnection(true));
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Pro", credits: 0, seenAt: Date.now() });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/flow/status",
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"credits":0') }),
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/flow/accounts", { cache: "no-store" });
    const [message, options] = (toast.info as unknown as { mock: { calls: [string, { action: { label: string; onClick: () => void } }][] } }).mock.calls[0];
    expect(message).toContain('"Conta do trabalho"');
    expect(options.action.label).toBe("Abrir o Flow na conta 1");
    const open = vi.fn();
    vi.stubGlobal("open", open);
    options.action.onClick();
    expect(open).toHaveBeenCalledWith("https://labs.google/fx/pt/tools/flow?authuser=1", "_blank", "noopener");
    expect(window.localStorage.getItem("cg-flow-authuser")).toBe("1");
    unmount();
  });

  it("não repete o aviso para a mesma conta e ignora resposta sem troca", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === "/api/flow/status") return Promise.resolve(json({ ok: true, active_id: "acc-b", switched: true }));
      return Promise.resolve(json({ accounts: [], active_id: null, needs_switch: false }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderHook(() => useFlowConnection(true));
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Pro", credits: 0 });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/flow/accounts", { cache: "no-store" });
    expect((toast.info as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0]).toContain('"outra conta"');
    unmount();
  });

  it("sem troca no servidor não chama a lista de contas", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ ok: true, active_id: "acc-a", switched: false })));
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderHook(() => useFlowConnection(true));
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Pro", credits: 500 });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(toast.info).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/flow/accounts", expect.anything());
    unmount();
  });

  it("manda o e-mail lido no Flow e avisa o servidor na hora em que os créditos zeram", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === "/api/flow/status") return Promise.resolve(json({ ok: true, active_id: "acc-a", switched: false }));
      return Promise.resolve(json({ accounts: [], active_id: null, needs_switch: false }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const posts = () => fetchMock.mock.calls.filter((call) => call[0] === "/api/flow/status") as unknown as [string, { body: string }][];
    const { unmount } = renderHook(() => useFlowConnection(true));
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Ultra", credits: 10, email: "conta.a@exemplo.com" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(posts()).toHaveLength(1);
    expect(posts()[0][1].body).toContain('"account_email":"conta.a@exemplo.com"');
    // Os créditos zeraram: avisa na hora, sem esperar os 5 minutos.
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Ultra", credits: 0, email: "conta.a@exemplo.com" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(posts()).toHaveLength(2);
    expect(posts()[1][1].body).toContain('"credits":0');
    // Leitura repetida com zero não gera outro envio.
    await act(async () => {
      sayFlow({ loggedIn: true, plan: "Ultra", credits: 0, email: "conta.a@exemplo.com" });
      await Promise.resolve();
    });
    expect(posts()).toHaveLength(2);
    unmount();
  });
});

describe("useFlowConnection procura a extensão recém-instalada", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("sem a extensão pergunta de novo a cada 3 s e vira conectado assim que ela responde", async () => {
    vi.useFakeTimers();
    const asked = vi.fn();
    const spy = vi.spyOn(window, "postMessage").mockImplementation((data: unknown) => { if ((data as { type?: string })?.type === "flow-status?") asked(); });
    const { result, unmount } = renderHook(() => useFlowConnection(true, false));
    expect(asked).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(6100); });
    expect(result.current.state).toBe("no-extension");
    const before = asked.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(9100); });
    expect(asked.mock.calls.length - before).toBeGreaterThanOrEqual(3);   // antes era 1 pergunta a cada 30 s

    await act(async () => { sayFlow({ loggedIn: true, version: "1.25.0" }); await Promise.resolve(); });
    expect(result.current.state).toBe("connected");
    const connectedAt = asked.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(asked.mock.calls.length).toBe(connectedAt);                    // conectado, volta ao ritmo de 30 s

    await act(async () => { result.current.recheck(); });
    expect(asked.mock.calls.length).toBe(connectedAt + 1);                // "conferir agora" pergunta na hora
    unmount(); spy.mockRestore();
  });
});
