import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { compact, daysAgo, durationLabel, ratioLabel } from "@/lib/radar";
import { FormatRadar } from "./format-radar";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const RULES = { max_subscribers: 50000, min_views: 10000, min_ratio: 2, window_days: 7, keep_days: 14 };
const NICHES = [
  { id: "n1", name: "GTA 6", query: "gta 6", language: "pt", region: "BR", finds: 1 },
  { id: "n2", name: "Renda extra", query: "renda extra", language: "pt", region: "BR", finds: 1 },
];
const FINDS = [
  { video_id: "aaa", niche_id: "n1", niche: "GTA 6", title: "Missão secreta no mapa", channel: "Canal do Zé", thumbnail: "https://i.ytimg.com/vi/aaa/hqdefault.jpg",
    published_at: "2026-11-28T10:00:00+00:00", duration_seconds: 45, views: 150000, likes: 900, comments: 70, subscribers: 5000, ratio: 30, refreshed_at: null, url: "https://www.youtube.com/shorts/aaa" },
  { video_id: "bbb", niche_id: "n2", niche: "Renda extra", title: "Ganhei com cortes", channel: "Ana", thumbnail: "",
    published_at: null, duration_seconds: 65, views: 22000, likes: 10, comments: 1, subscribers: 4000, ratio: 5.5, refreshed_at: null, url: "https://www.youtube.com/shorts/bbb" },
];

function stub(status: Record<string, unknown>, finds = FINDS) {
  const calls: { url: string; method: string; body: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: String(init?.body ?? "") });
    if (url.endsWith("/radar/status")) return new Response(JSON.stringify({ rules: RULES, last_sweep_at: "2026-12-01T12:00:00+00:00", ...status }));
    if (url.includes("/radar/finds")) return new Response(JSON.stringify({ niches: NICHES, items: finds }));
    if (url.endsWith("/radar/sweep")) return new Response(JSON.stringify({ niches: 2, found: 2, error: null }));
    return new Response(JSON.stringify({ ok: true }));
  }));
  return calls;
}

describe("números do radar", () => {
  it("escreve os números do jeito que se fala", () => {
    expect(compact(980)).toBe("980");
    expect(compact(5000)).toBe("5 mil");
    expect(compact(152300)).toBe("152 mil");
    expect(compact(1250000)).toBe("1,3 mi");
    expect(ratioLabel(30)).toBe("30 vezes o tamanho do canal");
    expect(ratioLabel(5.54)).toBe("5,5 vezes o tamanho do canal");
    expect(ratioLabel(1)).toBe("1 vez o tamanho do canal");
    expect(durationLabel(45)).toBe("45 s");
    expect(durationLabel(65)).toBe("1 min 5 s");
    const now = new Date("2026-12-01T12:00:00Z").getTime();
    expect(daysAgo("2026-11-30T11:00:00Z", now)).toBe("há 1 dia");
    expect(daysAgo("2026-11-28T10:00:00Z", now)).toBe("há 3 dias");
    expect(daysAgo("2026-12-01T10:00:00Z", now)).toBe("hoje");
  });
});

describe("Radar de formatos", () => {
  it("membro vê os vídeos, filtra por nicho e não vê os ajustes", async () => {
    stub({ can_view: true, admin: false, configured: true });
    render(<FormatRadar />);
    expect(await screen.findByText("30 vezes o tamanho do canal")).toBeInTheDocument();
    expect(screen.getByText("150 mil visualizações, canal Canal do Zé com 5 mil inscritos")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Abrir no YouTube" })[0]).toHaveAttribute("href", "https://www.youtube.com/shorts/aaa");
    expect(screen.queryByRole("button", { name: "Atualizar agora" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar no ClipSpy" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Renda extra/ }));
    expect(screen.getAllByTestId("radar-find")).toHaveLength(1);
    expect(screen.getByText("Ganhei com cortes")).toBeInTheDocument();
  });

  it("conta sem liberação vê só o aviso", async () => {
    const calls = stub({ can_view: false, admin: false, configured: true });
    render(<FormatRadar />);
    expect(await screen.findByText("O radar de formatos ainda não está liberado para a sua conta.")).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes("/finds"))).toBe(false);
  });

  it("administrador sem chave vê o que falta e não consegue atualizar", async () => {
    stub({ can_view: true, admin: true, configured: false, audience: "admin", last_sweep_at: null }, []);
    render(<FormatRadar />);
    expect(await screen.findByText("Falta a chave da API do YouTube")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizar agora" })).toBeDisabled();
    expect(screen.getByText(/O radar ainda não rodou/)).toBeInTheDocument();
  });

  it("administrador atualiza, libera para os membros, mexe nos nichos e guarda no ClipSpy", async () => {
    const calls = stub({ can_view: true, admin: true, configured: true, audience: "admin", last_error: "A cota diária da API do YouTube acabou." });
    render(<FormatRadar />);
    expect(await screen.findByText(/visível só para você/)).toBeInTheDocument();
    expect(screen.getByText(/A cota diária/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Atualizar agora" }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/radar/sweep") && call.method === "POST")).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Ajustar nichos" }));
    fireEvent.click(screen.getByRole("button", { name: "Todos os membros" }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/radar/audience") && call.body.includes("members"))).toBe(true));

    fireEvent.change(screen.getByLabelText("Nome do nicho"), { target: { value: "Maquiagem" } });
    fireEvent.change(screen.getByLabelText("Termo de busca no YouTube"), { target: { value: "tutorial de maquiagem" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar nicho" }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/radar/niches") && call.body.includes("Maquiagem"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Remover o nicho GTA 6" }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/radar/niches/n1") && call.method === "DELETE")).toBe(true));

    fireEvent.click(screen.getAllByRole("button", { name: "Guardar no ClipSpy" })[0]);
    await waitFor(() => {
      const saved = calls.find((call) => call.url.endsWith("/api/clipspy/references"));
      expect(saved?.body).toContain("https://www.youtube.com/shorts/aaa");
      expect(saved?.body).toContain("Missão secreta no mapa");
    });
  });
});
