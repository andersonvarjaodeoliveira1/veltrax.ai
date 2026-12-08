import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { toast } from "sonner";
import { BlockedAccounts } from "./blocked-accounts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const BLOCKED = { user_id: "user-bloq-1", email: "ana@exemplo.com", name: "Ana", strikes: 2, kind: "view_source", last_at: "2026-12-08T17:00:00+00:00", blocked: true, acknowledged: true };
const WARNED = { user_id: "user-aviso-2", email: "beto@exemplo.com", name: null, strikes: 1, kind: "devtools_shortcut", last_at: "2026-12-08T16:00:00+00:00", blocked: false, acknowledged: false };

function stub(items: object[], status = 200) {
  const calls: { url: string; method: string; body: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: String(init?.body ?? "") });
    if (method === "GET") return new Response(JSON.stringify({ limit: 2, items }), { status });
    return new Response(JSON.stringify({ ok: true }));
  }));
  return calls;
}

describe("Contas avisadas e bloqueadas (Admin)", () => {
  it("mostra a situação de cada conta e libera a bloqueada", async () => {
    const calls = stub([BLOCKED, WARNED]);
    render(<BlockedAccounts />);
    expect(await screen.findByText("ana@exemplo.com")).toBeInTheDocument();
    expect(screen.getByText("Bloqueada")).toBeInTheDocument();
    expect(screen.getByText("Tentou ver o código da página")).toBeInTheDocument();
    expect(screen.getByText("Avisada, ainda não apertou Entendido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zerar o aviso da conta beto@exemplo.com" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Liberar a conta ana@exemplo.com" }));
    await waitFor(() => expect(calls.some((call) => call.method === "DELETE" && call.url === "/api/admin/account-block" && call.body === '{"userId":"user-bloq-1"}')).toBe(true));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conta liberada"));
  });

  it("diz quando não há nenhuma conta na lista", async () => {
    stub([]);
    render(<BlockedAccounts />);
    expect(await screen.findByText("Nenhuma conta avisada ou bloqueada agora.")).toBeInTheDocument();
  });

  it("pede para destravar o Admin quando ele está travado", async () => {
    stub([], 403);
    render(<BlockedAccounts />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Destrave o Admin");
  });
});
