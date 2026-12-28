"use client";

/**
 * Motor de áudio do player de rádio.
 *
 * - O áudio toca num <audio> comum (rádio pública em HTTP/MP3, HLS quando o
 *   navegador suporta). O elemento vive fora do React para não remontar.
 * - As bandas do espectro saem de um AnalyserNode ligado ao mesmo áudio, então
 *   o desenho acompanha exatamente o que está tocando.
 * - Se o navegador bloquear o áudio (política de reprodução automática), o
 *   player fica pronto e começa no primeiro clique — nunca finge que tocou.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { logBands, smooth, BANDS } from "@/lib/radio-spectrum";

export type Station = {
  id: string;
  name: string;
  url: string;
  genre?: string;
  country?: string;
  bitrate?: string;
  favorite?: boolean;
};

export type RadioStatus = "parado" | "carregando" | "tocando" | "pausado" | "erro";

type AudioGraph = {
  el: HTMLAudioElement;
  ctx: AudioContext;
  analyser: AnalyserNode;
  source: MediaElementAudioSourceNode;
};

const FAVORITES_KEY = "clipgringa-radio-favoritos";
const VOLUME_KEY = "clipgringa-radio-volume";

function readFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function useRadio(stations: Station[]) {
  const graph = useRef<AudioGraph | null>(null);
  const wanted = useRef(false);
  const [current, setCurrent] = useState<Station | null>(null);
  const [status, setStatus] = useState<RadioStatus>("parado");
  const [error, setError] = useState<string>("");
  const [bands, setBands] = useState<number[]>(() => new Array(BANDS).fill(0));
  const [peaks, setPeaks] = useState<number[]>(() => new Array(BANDS).fill(0));
  const [level, setLevel] = useState(0);
  const [volume, setVolumeState] = useState(80);
  const [favorites, setFavorites] = useState<string[]>([]);

  // preferências salvas (só no navegador)
  useEffect(() => {
    setFavorites(readFavorites());
    try {
      const saved = Number(window.localStorage.getItem(VOLUME_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 100) setVolumeState(saved);
    } catch {
      /* sem armazenamento */
    }
  }, []);

  const buildGraph = useCallback((): AudioGraph | null => {
    if (graph.current) return graph.current;
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      const el = new Audio();
      el.crossOrigin = "anonymous";
      el.preload = "none";
      const ctx = new AudioCtor();
      const source = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      graph.current = { el, ctx, analyser, source };
      return graph.current;
    } catch {
      return null;
    }
  }, []);

  /** Toca uma estação. Devolve false quando o navegador exige um clique antes. */
  const play = useCallback(
    async (station: Station): Promise<boolean> => {
      const g = buildGraph();
      wanted.current = true;
      setError("");
      setCurrent(station);
      if (!g) {
        setStatus("erro");
        setError("Este navegador não toca áudio.");
        return false;
      }
      try {
        await g.ctx.resume();
      } catch {
        /* o clique seguinte tenta de novo */
      }
      if (g.el.src !== station.url) {
        g.el.src = station.url;
        g.el.load();
      }
      try {
        await g.el.play();
        setStatus("tocando");
        return true;
      } catch {
        setStatus("pausado");
        return false;
      }
    },
    [buildGraph],
  );

  const pause = useCallback(() => {
    wanted.current = false;
    graph.current?.el.pause();
    setStatus("pausado");
  }, []);

  const resume = useCallback(async () => {
    const g = graph.current;
    if (!g || !g.el.src) return;
    wanted.current = true;
    try {
      await g.ctx.resume();
      await g.el.play();
      setStatus("tocando");
    } catch {
      setStatus("pausado");
    }
  }, []);

  const toggle = useCallback(async () => {
    if (status === "tocando" || status === "carregando") pause();
    else await resume();
  }, [pause, resume, status]);

  const stop = useCallback(() => {
    const g = graph.current;
    wanted.current = false;
    if (g) {
      g.el.pause();
      g.el.removeAttribute("src");
      g.el.load();
    }
    setStatus("parado");
    setBands(new Array(BANDS).fill(0));
    setPeaks(new Array(BANDS).fill(0));
    setLevel(0);
  }, []);

  const setVolume = useCallback((v: number) => {
    const next = Math.min(100, Math.max(0, Math.round(v)));
    setVolumeState(next);
    if (graph.current) graph.current.el.volume = next / 100;
    try {
      window.localStorage.setItem(VOLUME_KEY, String(next));
    } catch {
      /* sem armazenamento */
    }
  }, []);

  const next = useCallback(async () => {
    if (!stations.length) return;
    const i = current ? stations.findIndex((s) => s.id === current.id) : -1;
    await play(stations[(i + 1 + stations.length) % stations.length]);
  }, [current, play, stations]);

  const prev = useCallback(async () => {
    if (!stations.length) return;
    const i = current ? stations.findIndex((s) => s.id === current.id) : 0;
    await play(stations[(i - 1 + stations.length) % stations.length]);
  }, [current, play, stations]);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prevList) => {
      const out = prevList.includes(id) ? prevList.filter((x) => x !== id) : [...prevList, id];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(out));
      } catch {
        /* sem armazenamento */
      }
      return out;
    });
  }, []);

  // eventos do elemento de áudio (uma vez só: o grafo é montado no primeiro uso)
  useEffect(() => {
    const g = graph.current ?? buildGraph();
    if (!g) return;
    const { el } = g;
    const onPlaying = () => setStatus("tocando");
    const onWaiting = () => setStatus((s) => (s === "tocando" ? "carregando" : s));
    const onPause = () => setStatus("pausado");
    const onError = () => {
      if (!wanted.current) return;
      setStatus("erro");
      setError("Não foi possível abrir esta estação agora.");
    };
    el.addEventListener("playing", onPlaying);
    el.addEventListener("waiting", onWaiting);
    el.addEventListener("pause", onPause);
    el.addEventListener("error", onError);
    el.volume = volume / 100;
    return () => {
      el.removeEventListener("playing", onPlaying);
      el.removeEventListener("waiting", onWaiting);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("error", onError);
    };
    // o volume inicial é aplicado uma vez; mudanças passam por setVolume
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildGraph]);

  // análise + peaks a 20 quadros por segundo (para quando a aba fica oculta)
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const data = new Uint8Array(1024);
    const tick = (t: number) => {
      raf = window.requestAnimationFrame(tick);
      if (t - last < 50) return;
      last = t;
      const g = graph.current;
      if (!g) return;
      g.analyser.getByteFrequencyData(data);
      const raw = logBands(data);
      setBands((prevBands) => smooth(prevBands, raw));
      setPeaks((prevPeaks) => prevPeaks.map((p, i) => Math.max(p * 0.985, raw[i])));
      const rms = Math.sqrt(raw.reduce((acc, v) => acc + v * v, 0) / raw.length);
      setLevel(rms);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => () => {
    const g = graph.current;
    if (g) {
      g.el.pause();
      g.el.removeAttribute("src");
      g.el.load();
    }
  }, []);

  return {
    current,
    status,
    error,
    bands,
    peaks,
    level,
    volume,
    favorites,
    play,
    pause,
    resume,
    toggle,
    stop,
    next,
    prev,
    setVolume,
    toggleFavorite,
  };
}

export type Radio = ReturnType<typeof useRadio>;
