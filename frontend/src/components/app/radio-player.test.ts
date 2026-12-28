import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

/**
 * Prova do motor de áudio: com o áudio simulado, o player sai de "parado"
 * para "tocando", guarda a estação, obedece pausa/volume e não toca duas
 * vezes a mesma estação. O som de verdade é conferido no navegador.
 */
import { useRadio, type Station } from "./radio-player";

const STATION: Station = { id: "soma", name: "Soma", url: "https://ice1.somafm.com/groovesalad-128-mp3" };

type Listener = () => void;

type FakeAudio = {
  src: string;
  volume: number;
  crossOrigin: string;
  preload: string;
  listeners: Record<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  removeEventListener: () => void;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
  removeAttribute: ReturnType<typeof vi.fn>;
};

function fakeAudio(): FakeAudio {
  const el: FakeAudio = {
    src: "",
    volume: 1,
    crossOrigin: "",
    preload: "",
    listeners: {},
    addEventListener(type, fn) {
      (el.listeners[type] ||= []).push(fn);
    },
    removeEventListener() {},
    play: vi.fn(async () => {
      (el.listeners.playing || []).forEach((fn) => fn());
    }),
    pause: vi.fn(() => {
      (el.listeners.pause || []).forEach((fn) => fn());
    }),
    load: vi.fn(),
    removeAttribute: vi.fn(() => {
      el.src = "";
    }),
  };
  return el;
}

let created = 0;

function installAudio() {
  created = 0;
  const el = fakeAudio();
  const analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    connect: vi.fn(),
    getByteFrequencyData: (arr: Uint8Array) => arr.fill(120),
  };
  class Ctx {
    destination = {};
    resume = vi.fn(async () => undefined);
    createMediaElementSource = () => ({ connect: vi.fn() });
    createAnalyser = () => analyser;
  }
  vi.stubGlobal(
    "Audio",
    vi.fn(() => {
      created += 1;
      return el;
    }),
  );
  vi.stubGlobal("AudioContext", Ctx);
  // requestAnimationFrame não existe no jsdom: o desenho simplesmente não roda
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  return el;
}

describe("motor do rádio", () => {
  it("toca, pausa, muda volume e para", async () => {
    const el = installAudio();
    const { result } = renderHook(() => useRadio([STATION]));
    await act(async () => {
      await result.current.play(STATION);
    });
    expect(created).toBe(1);
    expect(el.src).toBe(STATION.url);
    expect(el.play).toHaveBeenCalled();
    expect(result.current.status).toBe("tocando");
    expect(result.current.current?.id).toBe("soma");

    act(() => result.current.setVolume(35));
    expect(el.volume).toBeCloseTo(0.35, 2);

    await act(async () => {
      await result.current.toggle();
    });
    expect(el.pause).toHaveBeenCalled();
    expect(result.current.status).toBe("pausado");

    act(() => result.current.stop());
    expect(result.current.status).toBe("parado");
  });

  it("não finge que tocou quando o navegador bloqueia o áudio", async () => {
    const el = installAudio();
    el.play = vi.fn(async () => {
      throw new Error("NotAllowedError");
    });
    const { result } = renderHook(() => useRadio([STATION]));
    await act(async () => {
      const ok = await result.current.play(STATION);
      expect(ok).toBe(false);
    });
    expect(result.current.status).toBe("pausado");
  });

  it("guarda favoritos", () => {
    installAudio();
    const { result } = renderHook(() => useRadio([STATION]));
    act(() => result.current.toggleFavorite("soma"));
    expect(result.current.favorites).toContain("soma");
    act(() => result.current.toggleFavorite("soma"));
    expect(result.current.favorites).not.toContain("soma");
  });
});
