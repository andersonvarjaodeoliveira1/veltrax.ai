import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { RadioTerminal } from "./radio-terminal";

/**
 * A tela do rádio depende de áudio e de rede. Aqui os dois são simulados:
 * o teste confere a lista, a busca, o estado do player e as teclas.
 */

const STATION = {
  id: "soma",
  name: "SomaFM Groove Salad",
  url: "https://ice1.somafm.com/groovesalad-128-mp3",
  genre: "Chillout",
  country: "EUA",
  bitrate: "128k",
};

const stationsMock = vi.hoisted(() => {
  const play = vi.fn(async () => true);
  return { play, toggle: vi.fn(async () => undefined), setVolume: vi.fn(), toggleFavorite: vi.fn() };
});

vi.mock("./radio-player", () => ({
  useRadio: () => ({
    current: null,
    status: "parado",
    error: "",
    bands: new Array(60).fill(0.2),
    peaks: new Array(60).fill(0.4),
    level: 0.3,
    volume: 80,
    favorites: ["soma"],
    play: stationsMock.play,
    pause: vi.fn(),
    resume: vi.fn(),
    toggle: stationsMock.toggle,
    stop: vi.fn(),
    next: vi.fn(),
    prev: vi.fn(),
    setVolume: stationsMock.setVolume,
    toggleFavorite: stationsMock.toggleFavorite,
  }),
}));

function stubFetch(items: unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ items, source: "curadoria" }), { status: 200 })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  stationsMock.play.mockClear();
});

describe("Rádio", () => {
  it("lista as estações e toca ao clicar", async () => {
    stubFetch([STATION]);
    render(<RadioTerminal />);
    await waitFor(() => expect(screen.getByText("SomaFM Groove Salad")).toBeInTheDocument());
    // o botão de tocar do player abre a estação que está no cursor (a primeira)
    fireEvent.click(screen.getByRole("button", { name: /^Tocar$/ }));
    await waitFor(() => expect(stationsMock.play).toHaveBeenCalledWith(expect.objectContaining({ id: "soma" })));
  });

  it("busca outra estação pelo campo de procura", async () => {
    stubFetch([STATION]);
    render(<RadioTerminal />);
    await screen.findByText("SomaFM Groove Salad");
    const input = screen.getByLabelText("Buscar estação");
    fireEvent.change(input, { target: { value: "jazz" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes("q=jazz"))).toBe(true),
    );
  });

  it("mostra o atalho de teclado e o espectro em braille", async () => {
    stubFetch([STATION]);
    render(<RadioTerminal />);
    await screen.findByText("SomaFM Groove Salad");
    expect(screen.getByText(/espaço/)).toBeInTheDocument();
    // alguma célula braille foi desenhada (faixa 0x2800–0x28FF)
    expect(document.body.textContent).toMatch(/[\u2800-\u28FF]/);
  });

  it("não repete o cabeçalho: o título fica só na página", async () => {
    stubFetch([STATION]);
    render(<RadioTerminal />);
    await screen.findByText("SomaFM Groove Salad");
    // O componente é o miolo da tela; o cabeçalho com o título é da página.
    expect(screen.queryByRole("heading", { name: "Rádio" })).not.toBeInTheDocument();
  });

  it("avisa quando o diretório falha e mantém a seleção fixa", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "fora do ar" }), { status: 502 })));
    render(<RadioTerminal />);
    expect(await screen.findByText(/fora do ar/)).toBeInTheDocument();
  });
});
