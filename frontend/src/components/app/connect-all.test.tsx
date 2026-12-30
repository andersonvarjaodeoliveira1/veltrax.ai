import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const flow = vi.hoisted(() => ({ state: "connected" as string }));
const flow2 = vi.hoisted(() => ({ recheck: vi.fn() }));
vi.mock("@/hooks/use-flow-connection", () => ({ useFlowConnection: () => ({ state: flow.state, account: { plan: null, credits: null }, recheck: flow2.recheck }) }));
const probe = vi.hoisted(() => ({ value: "ready" as string }));
vi.mock("@/lib/account-ai", async (orig) => ({ ...(await orig<typeof import("@/lib/account-ai")>()), probeSite: vi.fn(async () => probe.value) }));
import { ConnectAll } from "./connect-all";
import { probeSite } from "@/lib/account-ai";

describe("ConnectAll", () => {
  beforeEach(() => { window.localStorage.clear(); });
  it("shows all connected and picks Gemini", async () => {
    flow.state = "connected"; probe.value = "ready";
    render(<ConnectAll />);
    expect(await screen.findByText(/Já conectado ✓ Pode criar seus vídeos/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(window.localStorage.getItem("gv-account-ai-v1") ?? "").toContain("gemini"));
  });
  it("offers the connect button when something is missing", async () => {
    flow.state = "logged-out"; probe.value = "login";
    render(<ConnectAll />);
    expect(await screen.findByRole("button", { name: /Abrir Flow e Gemini/ })).toBeTruthy();
  });
  it("closes only the tabs it opened once Flow and Gemini are connected", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const tabs = [{ close: vi.fn(), location: { href: "" }, opener: {} }, { close: vi.fn(), location: { href: "" }, opener: {} }];
    const open = vi.spyOn(window, "open").mockImplementation(() => tabs.shift() as unknown as Window);
    const all = [...tabs];
    flow.state = "connected"; probe.value = "login";
    render(<ConnectAll />);
    fireEvent.click(await screen.findByRole("button", { name: /Abrir Flow e Gemini/ }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(all[0].location.href).toContain("labs.google");
    probe.value = "ready";
    await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(all[0].close).toHaveBeenCalled();
    expect(all[1].close).toHaveBeenCalled();
    open.mockRestore(); vi.useRealTimers();
  });
  it("checks Gemini on its own once Flow is connected", async () => {
    flow.state = "connected"; probe.value = "login";
    vi.mocked(probeSite).mockClear();
    render(<ConnectAll />);
    await waitFor(() => expect(vi.mocked(probeSite)).toHaveBeenCalledWith("gemini", true));
  });
  it("keeps Gemini green after its tab is closed (remembered login)", async () => {
    window.localStorage.setItem("gv-gemini-ok-v1", String(Date.now()));
    flow.state = "connected"; probe.value = "notab";
    render(<ConnectAll />);
    expect(await screen.findByText(/Já conectado ✓ Pode criar seus vídeos/, {}, { timeout: 4000 })).toBeTruthy();
  });
  it("turns Gemini pending again when the extension sees the account logged out", async () => {
    window.localStorage.setItem("gv-gemini-ok-v1", String(Date.now()));
    flow.state = "connected"; probe.value = "login";
    render(<ConnectAll />);
    await waitFor(() => expect(screen.getByTestId("connect-step-gem")).toHaveAttribute("data-state", "active"));
    expect(window.localStorage.getItem("gv-gemini-ok-v1")).toBeNull();
  });
  it("without the extension says it keeps looking and lets the member check right away", async () => {
    flow.state = "no-extension"; probe.value = "notab"; flow2.recheck.mockClear();
    render(<ConnectAll />);
    expect(screen.getByTestId("connect-step-ext")).toHaveTextContent(/Continuo procurando sozinho/);
    expect(screen.getByText("Confiro sozinho a cada 3 segundos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Já instalei, conferir agora" }));
    expect(flow2.recheck).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Procurando a extensão…" })).toBeDisabled();
    expect(screen.getByText("Aguarde alguns segundos.")).toBeTruthy();
  });
  it("while still checking says to wait instead of looking stuck", () => {
    flow.state = "unknown"; probe.value = "notab";
    render(<ConnectAll />);
    expect(screen.getByTestId("connect-step-ext")).toHaveTextContent("Procurando a extensão no Chrome, aguarde…");
  });
  it("with the extension found, the Gemini step says it is checking the account", async () => {
    flow.state = "logged-out"; probe.value = "checking";
    render(<ConnectAll />);
    await waitFor(() => expect(screen.getByTestId("connect-step-gem")).toHaveTextContent("Conferindo a sua conta, aguarde…"));
  });
});
