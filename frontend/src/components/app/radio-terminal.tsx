"use client";

/**
 * Tela do Rádio Terminal do ClipGringa.
 *
 * A ideia é a mesma do player de terminal que o dono pediu: uma janela de
 * terminal com a lista de estações, o espectro em braille, o medidor de volume
 * e as teclas de atalho. O áudio é real (o navegador toca a estação), então o
 * desenho acompanha exatamente o que está saindo na caixa de som.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Heart, Loader2, Pause, Play, Radio as RadioIcon, RotateCcw, Search, SkipBack, SkipForward, Square,
} from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { cn } from "@/lib/utils";
import { barRows, dbLabel, spectrumLines, vuBlocks } from "@/lib/radio-spectrum";
import { useRadio, type Station } from "./radio-player";

type DirState = { loading: boolean; items: Station[]; source: string; error: string };

const FALLBACK: Station[] = [
  { id: "somafm-groovesalad", name: "SomaFM Groove Salad", url: "https://ice1.somafm.com/groovesalad-128-mp3", genre: "Chillout", country: "EUA", bitrate: "128k" },
  { id: "radiofrance-fip", name: "FIP", url: "https://icecast.radiofrance.fr/fip-midfi.mp3", genre: "Eclético", country: "França", bitrate: "128k" },
];

function StationRow({
  station, index, active, favorite, onPlay, onFavorite,
}: {
  station: Station; index: number; active: boolean; favorite: boolean;
  onPlay: () => void; onFavorite: () => void;
}) {
  return (
    <li
      className={cn(
        "group flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors",
        active ? "bg-[#bda6ff] text-[#0a0b17]" : "text-[#ceccdf] hover:bg-white/5",
      )}
    >
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-label={`Tocar ${station.name}`}>
        <span className={cn("w-6 shrink-0 tabular-nums", active ? "text-[#0a0b17]/70" : "text-[#a5a4bc]")}>{String(index + 1).padStart(2, "0")}</span>
        <span className="truncate font-medium">{station.name}</span>
        <span className={cn("ml-auto hidden shrink-0 gap-2 text-[11px] sm:flex", active ? "text-[#0a0b17]/70" : "text-[#a5a4bc]")}>
          {station.genre ? <span className="max-w-[9ch] truncate">{station.genre}</span> : null}
          {station.country ? <span className="max-w-[8ch] truncate">{station.country}</span> : null}
          {station.bitrate ? <span>{station.bitrate}</span> : null}
        </span>
      </button>
      <button
        type="button"
        onClick={onFavorite}
        aria-label={favorite ? `Tirar ${station.name} dos favoritos` : `Favoritar ${station.name}`}
        aria-pressed={favorite}
        className={cn("shrink-0 rounded p-1", favorite ? "text-[#f193ca]" : active ? "text-[#0a0b17]/50" : "text-[#474560] hover:text-[#bda6ff]")}
      >
        <Heart className={cn("size-3.5", favorite && "fill-current")} />
      </button>
    </li>
  );
}

export function RadioTerminal() {
  const [dir, setDir] = useState<DirState>({ loading: true, items: FALLBACK, source: "", error: "" });
  const [query, setQuery] = useState("");
  const [showBars, setShowBars] = useState(false);
  const [cursor, setCursor] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const stations = useMemo(() => dir.items, [dir.items]);

  const radio = useRadio(stations);
  const { favorites } = radio;

  const ordered = useMemo(() => {
    const fav = dir.items.filter((s) => favorites.includes(s.id));
    const rest = dir.items.filter((s) => !favorites.includes(s.id));
    return [...fav, ...rest];
  }, [dir.items, favorites]);

  const load = useCallback(async (q: string) => {
    setDir((d) => ({ ...d, loading: true, error: "" }));
    try {
      const res = await fetch(`/api/radio${q ? `?q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
      const data = (await res.json()) as { items?: Station[]; source?: string; detail?: string };
      if (!res.ok) throw new Error(data.detail || "Falha ao carregar as estações");
      setDir({ loading: false, items: data.items?.length ? data.items : FALLBACK, source: data.source || "", error: "" });
      setCursor(0);
    } catch (e) {
      setDir((d) => ({ ...d, loading: false, error: e instanceof Error ? e.message : "Falha ao carregar" }));
    }
  }, []);

  useEffect(() => {
    void load("");
  }, [load]);

  const playAt = useCallback(
    (i: number) => {
      const station = ordered[i];
      if (!station) return;
      setCursor(i);
      void radio.play(station);
    },
    [ordered, radio],
  );

  // teclas do player: espaço, setas, v, f, /, m
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      if (e.key === " ") {
        e.preventDefault();
        if (radio.current) void radio.toggle();
        else playAt(cursor);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => Math.min(ordered.length - 1, c + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        playAt(cursor);
      } else if (e.key.toLowerCase() === "v") {
        setShowBars((v) => !v);
      } else if (e.key.toLowerCase() === "f" && radio.current) {
        radio.toggleFavorite(radio.current.id);
      } else if (e.key.toLowerCase() === "m") {
        radio.setVolume(radio.volume === 0 ? 80 : 0);
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cursor, ordered.length, playAt, radio]);

  const statusLabel: Record<string, string> = {
    parado: "PARADO",
    carregando: "CARREGANDO",
    tocando: "TOCANDO",
    pausado: "PAUSADO",
    erro: "ERRO",
  };
  const live = radio.status === "tocando" || radio.status === "carregando";
  const vizLines = showBars
    ? barRows(radio.bands, 56, 10)
    : spectrumLines(radio.bands, radio.peaks, 56, 10);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={RadioIcon}
        title="Rádio"
        description="Música para trabalhar enquanto os cortes ficam prontos: estações do mundo inteiro, com espectro de verdade. Toca aqui no navegador, sem instalar nada."
      />

      <div className="overflow-hidden rounded-[14px] border border-[#2c2c40] bg-[#0a0b17] text-[#f6f5ff] shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]">
        {/* barra do título */}
        <div className="flex items-center gap-2 border-b border-[#2c2c40] bg-[#161627] px-3 py-2 font-mono text-[12px]">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </span>
          <span className="ml-2 text-[#a5a4bc]">clipgringa radio</span>
          <span className={cn("ml-auto rounded px-2 py-0.5 text-[10px] font-semibold tracking-wider", live ? "bg-[#92dfb5]/15 text-[#92dfb5]" : "bg-white/5 text-[#a5a4bc]")}>
            {live ? "LIVE" : statusLabel[radio.status] ?? radio.status}
          </span>
        </div>

        <div className="grid gap-0 md:grid-cols-[minmax(0,300px)_1fr]">
          {/* lista de estações */}
          <div className="border-[#2c2c40] p-3 md:border-r">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load(query.trim());
              }}
              className="mb-3 flex items-center gap-2 rounded-md border border-[#2c2c40] bg-[#10101f] px-2"
            >
              <Search className="size-3.5 shrink-0 text-[#a5a4bc]" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="buscar estação e Enter"
                aria-label="Buscar estação"
                className="h-9 min-w-0 flex-1 bg-transparent font-mono text-[12px] text-[#f6f5ff] outline-none placeholder:text-[#474560]"
              />
              {dir.loading ? <Loader2 className="size-3.5 animate-spin text-[#bda6ff]" /> : null}
            </form>
            <div className="mb-1 flex items-center justify-between px-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#a5a4bc]">
              <span>estações</span>
              <button
                type="button"
                onClick={() => void load("")}
                className="flex items-center gap-1 hover:text-[#bda6ff]"
                aria-label="Voltar para as estações curadas"
              >
                <RotateCcw className="size-3" /> curadas
              </button>
            </div>
            <ul className="max-h-[268px] space-y-0.5 overflow-y-auto pr-1" role="listbox" aria-label="Estações de rádio">
              {ordered.map((station, i) => (
                <StationRow
                  key={station.id}
                  station={station}
                  index={i}
                  active={radio.current?.id === station.id}
                  favorite={favorites.includes(station.id)}
                  onPlay={() => playAt(i)}
                  onFavorite={() => radio.toggleFavorite(station.id)}
                />
              ))}
              {!ordered.length && !dir.loading ? (
                <li className="px-2 py-6 text-center font-mono text-[12px] text-[#a5a4bc]">Nenhuma estação encontrada.</li>
              ) : null}
            </ul>
            {dir.error ? <p className="mt-2 px-1 font-mono text-[11px] text-[#ffab80]">{dir.error}</p> : null}
          </div>

          {/* espectro e controles */}
          <div className="flex min-w-0 flex-col p-3">
            <div className="mb-2 font-mono text-[12px]">
              {radio.current ? (
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="truncate font-semibold text-[#f6f5ff]">{radio.current.name}</span>
                  <span className="text-[#92dfb5]">{radio.current.bitrate || "stream"}</span>
                  {radio.current.genre ? <span className="text-[#a5a4bc]">{radio.current.genre}</span> : null}
                  {radio.error ? <span className="text-[#ffab80]">{radio.error}</span> : null}
                </div>
              ) : (
                <span className="text-[#a5a4bc]">escolha uma estação para começar</span>
              )}
            </div>

            <pre
              aria-hidden
              className="select-none overflow-hidden whitespace-pre font-mono text-[11px] leading-[1.05] text-[#bda6ff] [text-shadow:0_0_14px_rgba(189,166,255,0.35)]"
            >
              {vizLines.map((line, i) => (
                <span key={i} className="block">
                  {line}
                </span>
              ))}
            </pre>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-[11px]">
              <span className="text-[#bda6ff]">VOL {vuBlocks(radio.volume / 100)}</span>
              <span className="tabular-nums text-[#a5a4bc]">{String(radio.volume).padStart(3, " ")}%</span>
              <span className="tabular-nums text-[#a5a4bc]">{dbLabel(radio.level)}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={radio.volume}
                onChange={(e) => radio.setVolume(Number(e.target.value))}
                aria-label="Volume"
                className="ml-auto h-1 w-28 cursor-pointer accent-[#bda6ff]"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void radio.prev()} aria-label="Estação anterior" className="rounded-md border border-[#2c2c40] p-2 text-[#ceccdf] hover:border-[#bda6ff] hover:text-[#bda6ff]">
                <SkipBack className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => (radio.current ? void radio.toggle() : playAt(cursor))}
                className="flex items-center gap-2 rounded-md bg-[#bda6ff] px-3 py-2 text-[12px] font-semibold text-[#0a0b17] hover:bg-[#ceccdf]"
              >
                {radio.status === "carregando" ? <Loader2 className="size-4 animate-spin" /> : radio.status === "tocando" ? <Pause className="size-4" /> : <Play className="size-4" />}
                {radio.status === "tocando" ? "Pausar" : "Tocar"}
              </button>
              <button type="button" onClick={() => void radio.next()} aria-label="Próxima estação" className="rounded-md border border-[#2c2c40] p-2 text-[#ceccdf] hover:border-[#bda6ff] hover:text-[#bda6ff]">
                <SkipForward className="size-4" />
              </button>
              <button type="button" onClick={radio.stop} aria-label="Parar" className="rounded-md border border-[#2c2c40] p-2 text-[#ceccdf] hover:border-[#ffab80] hover:text-[#ffab80]">
                <Square className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => radio.current && radio.toggleFavorite(radio.current.id)}
                aria-label="Favoritar estação atual"
                aria-pressed={radio.current ? favorites.includes(radio.current.id) : false}
                className={cn("rounded-md border p-2", radio.current && favorites.includes(radio.current.id) ? "border-[#f193ca] text-[#f193ca]" : "border-[#2c2c40] text-[#ceccdf] hover:border-[#f193ca] hover:text-[#f193ca]")}
              >
                <Heart className={cn("size-4", radio.current && favorites.includes(radio.current.id) && "fill-current")} />
              </button>
              <button
                type="button"
                onClick={() => setShowBars((v) => !v)}
                className="ml-auto rounded-md border border-[#2c2c40] px-2 py-2 font-mono text-[10px] uppercase tracking-wider text-[#a5a4bc] hover:border-[#bda6ff] hover:text-[#bda6ff]"
              >
                {showBars ? "braille" : "barras"}
              </button>
            </div>

            <p className="mt-3 font-mono text-[10px] leading-relaxed text-[#474560]">
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">espaço</span> tocar ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">↑ ↓</span> escolher ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">enter</span> abrir ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">v</span> visual ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">f</span> favoritar ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">m</span> mudo ·{" "}
              <span className="rounded bg-[#161627] px-1 text-[#bda6ff]">/</span> buscar
            </p>
          </div>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {dir.source === "curadoria" ? "Mostrando a seleção fixa. " : null}
        Algumas estações podem ficar fora do ar de vez em quando; nesse caso escolha outra ou tente de novo.
      </p>
    </div>
  );
}
