import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { toast } from "sonner";
import { BlockedAddresses } from "./blocked-addresses";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const ITEM = { ip: "209.101.217.112", reason: "ai_probe_visit", detail: "/api/interno/mapa-do-sistema.json okhttp/4.12.0", hits: 3,
  blocked_at: "2026-12-03T10:46:00+00:00", last_at: "2026-12-03T10:46:00+00:00", expires_at: "2027-01-02T10:46:00+00:00" };

function stub(items = [ITEM], answer: { status?: number; detail?: string } = {}) {
  const calls: { url: string; method: string; body: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: String(init?.body ?? "") });
    if (method === "GET") return new Response(JSON.stringify({ days: 30, items }));
    return new Response(JSON.stringify(answer.detail ? { detail: answer.detail } : { ok: true }), { status: answer.status ?? 200 });
  }));
  return calls;
}

describe("Endereços bloqueados (Admin)", () => {
  it("mostra o endereço, o motivo em palavras e libera", async () => {
    const calls = stub();
    render(<BlockedAddresses />);
    expect(await screen.findByText("209.101.217.112")).toBeInTheDocument();
    expect(screen.getByText("Pediu um arquivo que só robô procura")).toBeInTheDocument();
    expect(screen.getByText(/vence sozinho em 30 dias/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Liberar o endereço 209.101.217.112" }));
    await waitFor(() => expect(calls.some((call) => call.method === "DELETE" && call.url === "/api/admin/ip-blocks?ip=209.101.217.112")).toBe(true));
    expect(toast.success).toHaveBeenCalledWith("Endereço liberado");
  });

  it("bloqueia um endereço na mão e mostra o motivo quando o servidor recusa", async () => {
    const calls = stub([], { status: 400, detail: "Esse é o endereço que você está usando agora. Bloquear tiraria o seu próprio acesso." });
    render(<BlockedAddresses />);
    expect(await screen.findByText("Nenhum endereço bloqueado agora.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Bloquear um endereço (IP)"), { target: { value: " 45.33.32.156 " } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear endereço" }));
    await waitFor(() => expect(calls.some((call) => call.method === "POST" && call.body === '{"ip":"45.33.32.156"}')).toBe(true));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("próprio acesso")));
  });

  it("avisa quando o Admin está travado", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    render(<BlockedAddresses />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Destrave o Admin");
  });
});
