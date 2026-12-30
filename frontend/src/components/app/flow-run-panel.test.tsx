import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FlowRunPanel, type FlowProgress } from "./flow-run-panel";

function progress(limit: FlowProgress["limit"]): FlowProgress {
  return {
    at: Date.now(), running: true, total: 2, done: 0, errors: 0, phase: "vídeo", now: "Cena 1", current: { vi: 0, si: 0 }, startedAt: Date.now() - 5000, jobStartedAt: Date.now() - 2000, dur: {},
    jobs: [{ key: "0-0", vi: 0, si: 0, file: "a.mp4", done: false, error: "" }, { key: "0-1", vi: 0, si: 1, file: "b.mp4", done: false, error: "" }], limit,
  };
}
function send(data: FlowProgress) {
  act(() => { window.dispatchEvent(new MessageEvent("message", { data: { source: "clipgringa-flow", type: "progress", data }, source: window, origin: window.location.origin })); });
}

afterEach(() => vi.unstubAllGlobals());

describe("FlowRunPanel · limite do Flow", () => {
  it("mostra o cronômetro quando o Flow informou o tempo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(progress({ since: Date.now(), resumeAt: Date.now() + 125_000, known: true, kind: "limit", message: "Tente novamente em 2 minutos" }));
    const box = await screen.findByTestId("flow-limit");
    expect(box).toHaveTextContent("atingiu o limite");
    expect(box).toHaveTextContent(/2:0\d|2:05|2:04/);
    expect(box).toHaveTextContent("Trocar de conta");
    expect(box).toHaveTextContent("Tente novamente em 2 minutos");
  });
  it("avisa que não sabe o tempo e que créditos acabaram", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(progress({ since: Date.now(), resumeAt: Date.now() + 120_000, known: false, kind: "credits", message: "" }));
    const box = await screen.findByTestId("flow-limit");
    expect(box).toHaveTextContent("créditos desta conta do Flow acabaram");
    expect(box).toHaveTextContent("não disse quanto tempo");
  });
  it("não mostra nada sem limite", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(progress(null));
    await screen.findByTestId("flow-progress");
    expect(screen.queryByTestId("flow-limit")).toBeNull();
  });
});

describe("FlowRunPanel · variações ao terminar", () => {
  const finished = (): FlowProgress => ({ ...progress(null), running: false, done: 2, jobs: progress(null).jobs.map((job) => ({ ...job, done: true })) });
  it("pergunta se quer variações só quando termina e entrega a quantidade escolhida", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    const onVariations = vi.fn();
    render(<FlowRunPanel onRetake={() => {}} onVariations={onVariations} />);
    send(progress(null));
    await screen.findByTestId("flow-progress");
    expect(screen.queryByTestId("ask-variations")).toBeNull();
    send(finished());
    expect(await screen.findByTestId("ask-variations")).toHaveTextContent("Quer criar variações deste vídeo?");
    await userEvent.click(screen.getByRole("button", { name: "3 variações" }));
    await userEvent.click(screen.getByRole("button", { name: "Sim, criar variações" }));
    expect(onVariations).toHaveBeenCalledWith(3);
    expect(screen.queryByTestId("ask-variations")).toBeNull();
  });
});

describe("FlowRunPanel · só a geração atual", () => {
  it("não mostra o vídeo de um criativo antigo que tem o mesmo nome de arquivo", async () => {
    const old = new Date(Date.now() - 3 * 3600_000).toISOString();
    const fresh = new Date().toISOString();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [
      { id: "novo", file: "b.mp4", created_at: fresh },
      { id: "antigo-a", file: "a.mp4", created_at: old },
      { id: "antigo-b", file: "b.mp4", created_at: old },
    ] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(progress(null));
    // a cena 2 (b.mp4) tem vídeo novo; a cena 1 (a.mp4) só tem o antigo e não pode aparecer
    expect(await screen.findByLabelText("Assistir a cena 2 do vídeo 1")).toBeInTheDocument();
    expect(screen.queryByLabelText("Assistir a cena 1 do vídeo 1")).not.toBeInTheDocument();
    expect(document.querySelector('video[src*="antigo"]')).toBeNull();
    expect(document.querySelector('video[src*="/novo/"]')).not.toBeNull();
  });
});

describe("FlowRunPanel · cena que não chegou", () => {
  const finished = (at: number): FlowProgress => ({ ...progress(null), at, running: false, done: 2, startedAt: at - 600_000,
    jobs: [{ key: "0-0", vi: 0, si: 0, file: "a.mp4", done: true, error: "" }, { key: "0-1", vi: 0, si: 1, file: "b.mp4", done: true, error: "" }] });

  it("avisa quando o Flow terminou e uma cena não está no ClipGringa", async () => {
    const at = Date.now() - 120_000;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [{ id: "v1", file: "a.mp4", created_at: new Date(at - 60_000).toISOString() }] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(finished(at));
    const box = await screen.findByTestId("flow-missing");
    expect(box).toHaveTextContent("1 cena não chegou ao ClipGringa");
    expect(box).toHaveTextContent("b.mp4");
  });

  it("não avisa quando todas as cenas chegaram", async () => {
    const at = Date.now() - 120_000;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [{ id: "v1", file: "a.mp4", created_at: new Date(at - 60_000).toISOString() }, { id: "v2", file: "b.mp4", created_at: new Date(at - 30_000).toISOString() }] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send(finished(at));
    expect(await screen.findByTestId("final-open")).toBeInTheDocument();
    expect(screen.queryByTestId("flow-missing")).not.toBeInTheDocument();
  });
});

describe("FlowRunPanel · esperando o clique e mostrando o que está sendo gerado", () => {
  it("pacote salvo sem ninguém clicar em Começar: diz o que fazer, não diz pausada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    send({ ...progress(null), running: false, startedAt: 0, jobStartedAt: 0, current: null, phase: "", now: "Pacote salvo. Passo 1: clique em “Novo projeto” aqui no Flow." });
    const panel = await screen.findByTestId("flow-progress");
    expect(panel).toHaveAttribute("data-mode", "waiting");
    expect(panel).toHaveTextContent("Falta um clique seu no Flow");
    expect(panel).not.toHaveTextContent("Geração pausada");
    expect(panel).not.toHaveTextContent("aqui no Flow");
    expect(screen.getByTestId("flow-waiting")).toHaveTextContent("clique em “Começar”");
    expect(screen.getByRole("link", { name: /Abrir o Flow/ })).toHaveAttribute("target", "_blank");
    expect(panel).toHaveTextContent("esperando o Começar");
  });
  it("gerando: diz qual cena e qual etapa, e destaca a cena da vez", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    const data = progress(null);
    data.jobs[0].sname = "Selfie no espelho com zoom";
    send({ ...data, phase: "imagem" });
    expect(await screen.findByTestId("flow-now")).toHaveTextContent("Gerando agora: Selfie no espelho com zoom, criando a foto de partida. Cena 1 de 2.");
    expect(screen.getByTestId("flow-progress")).toHaveAttribute("data-mode", "running");
    expect(document.querySelectorAll("[data-running=true]")).toHaveLength(1);
  });
  it("parou no meio: explica como continuar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ videos: [] }))));
    render(<FlowRunPanel onRetake={() => {}} />);
    const data = progress(null);
    data.jobs[0].done = true;
    send({ ...data, running: false, done: 1, current: null });
    const panel = await screen.findByTestId("flow-progress");
    expect(panel).toHaveAttribute("data-mode", "paused");
    expect(panel).toHaveTextContent("Geração pausada");
    expect(panel).toHaveTextContent("volte à aba do Flow e clique em Começar");
  });
});
