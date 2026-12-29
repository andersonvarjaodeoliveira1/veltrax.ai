"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play, Scissors, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { looksApi, resultFileUrl, type LookItem } from "@/lib/looks-api";
import { canSplit, clock, editedDuration, isCut, keepRanges, locate, removePiece, splitAt, toEdited, wholeVideo, type Piece } from "@/lib/video-cut";
import { primary, quiet } from "./ui";

type Thumb = { time: number; url: string };
const THUMBS = 12;
const tool = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-white/15 px-4 text-sm text-white/85 disabled:opacity-40";
const seconds = (value: number) => value.toFixed(1).replace(".", ",");

/** Tira quadros do vídeo para a linha do tempo. Onde o navegador não deixa (ou no teste), a linha fica sem as miniaturas. */
function useThumbs(src: string | null, duration: number): Thumb[] {
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  useEffect(() => {
    setThumbs([]);
    if (!src || duration <= 0) return;
    let alive = true;
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    (async () => {
      try {
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!context) return;
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = () => reject(new Error("vídeo"));
          video.src = src;
        });
        canvas.width = 72;
        canvas.height = Math.round(72 * ((video.videoHeight || 16) / (video.videoWidth || 9)));
        const found: Thumb[] = [];
        for (let index = 0; index < THUMBS && alive; index++) {
          const time = Math.min(duration - 0.05, (duration * (index + 0.5)) / THUMBS);
          await new Promise<void>((resolve) => { video.onseeked = () => resolve(); video.currentTime = time; });
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          found.push({ time, url: canvas.toDataURL("image/jpeg", 0.6) });
          if (alive) setThumbs([...found]);
        }
      } catch { /* sem miniaturas: a linha do tempo continua funcionando */ }
    })();
    return () => { alive = false; video.removeAttribute("src"); video.load(); };
  }, [src, duration]);
  return thumbs;
}

/** As miniaturas de um pedaço: as que caem dentro dele ou, sem nenhuma, a mais próxima. */
function thumbsOf(thumbs: Thumb[], piece: Piece): Thumb[] {
  const inside = thumbs.filter((thumb) => thumb.time >= piece.start && thumb.time < piece.end);
  if (inside.length || !thumbs.length) return inside;
  const middle = (piece.start + piece.end) / 2;
  return [thumbs.reduce((best, thumb) => (Math.abs(thumb.time - middle) < Math.abs(best.time - middle) ? thumb : best))];
}

/**
 * Corte simples (pedido do dono em 29/12): a pessoa leva a agulha até o ponto, aperta "Dividir aqui", escolhe o pedaço
 * ruim e aperta "Apagar pedaço". "Salvar corte" grava um vídeo novo na galeria só com o que ficou.
 */
export function VideoCutter({ item, onClose, onSaved }: { item: LookItem | null; onClose: () => void; onSaved: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const [duration, setDuration] = useState(0);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [history, setHistory] = useState<Piece[][]>([]);
  const [playhead, setPlayhead] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [replace, setReplace] = useState(false);
  const [saving, setSaving] = useState(false);
  const src = item ? resultFileUrl(item.id) : null;
  const thumbs = useThumbs(src, duration);
  const total = editedDuration(pieces);
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;

  useEffect(() => { setDuration(0); setPieces([]); setHistory([]); setPlayhead(0); setSelected(null); setPlaying(false); setReplace(false); setSaving(false); }, [item?.id]);

  const seek = useCallback((edited: number, list: Piece[] = piecesRef.current) => {
    const clamped = Math.max(0, Math.min(edited, editedDuration(list)));
    setPlayhead(clamped);
    const video = videoRef.current;
    if (video && list.length) video.currentTime = locate(list, clamped).source;
  }, []);

  // Enquanto toca, a agulha acompanha o vídeo e pula os pedaços apagados.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      const list = piecesRef.current;
      if (video && list.length) {
        const now = video.currentTime;
        const index = list.findIndex((piece) => now >= piece.start - 0.02 && now < piece.end - 0.02);
        if (index < 0) {
          const next = list.find((piece) => piece.start > now - 0.02);
          if (next) video.currentTime = next.start;
          else { video.pause(); setPlaying(false); setPlayhead(editedDuration(list)); return; }
        } else setPlayhead(toEdited(list, now));
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playing]);

  function toggle() {
    const video = videoRef.current;
    if (!video || !pieces.length) return;
    if (playing) { video.pause(); setPlaying(false); return; }
    if (playhead >= total - 0.05) seek(0);
    void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }
  function change(next: Piece[], select: number | null, edited: number) {
    setHistory((current) => [...current, pieces]);
    setPieces(next);
    setSelected(select);
    seek(edited, next);
  }
  function split() {
    const next = splitAt(pieces, playhead);
    if (next === pieces) return;
    change(next, locate(next, playhead).index, playhead);
  }
  function remove() {
    if (selected === null) return;
    const next = removePiece(pieces, selected);
    if (next === pieces) return;
    const before = pieces.slice(0, selected).reduce((sum, piece) => sum + (piece.end - piece.start), 0);
    change(next, null, Math.min(before, editedDuration(next)));
  }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(history.slice(0, -1));
    setPieces(last);
    setSelected(null);
    seek(Math.min(playhead, editedDuration(last)), last);
  }
  function pointAt(clientX: number) {
    const box = lineRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || total <= 0) return;
    const edited = Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * total;
    seek(edited);
    setSelected(locate(pieces, edited).index);
  }
  function onKey(event: React.KeyboardEvent) {
    const step = event.shiftKey ? 1 : 0.1;
    if (event.key === "ArrowLeft") seek(playhead - step);
    else if (event.key === "ArrowRight") seek(playhead + step);
    else if (event.key === "Home") seek(0);
    else if (event.key === "End") seek(total);
    else return;
    event.preventDefault();
  }
  async function save() {
    if (!item || saving) return;
    setSaving(true);
    videoRef.current?.pause();
    setPlaying(false);
    try {
      await looksApi.cut(item.id, keepRanges(pieces), replace);
      toast.success(replace ? "Corte salvo no lugar do original" : "Corte salvo na galeria, ao lado do original");
      onSaved();
      onClose();
    } catch (e) { toast.error((e as Error).message); }
    setSaving(false);
  }

  const changed = isCut(pieces, duration);
  const marks = total <= 0 ? [] : Array.from({ length: Math.floor(total / (total <= 20 ? 1 : total <= 60 ? 5 : 10)) + 1 }, (_, index) => index * (total <= 20 ? 1 : total <= 60 ? 5 : 10));

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      {item ? (
        <DialogContent className="max-h-[94vh] max-w-3xl overflow-y-auto bg-card" data-testid="looks-cutter">
          <DialogTitle>Cortar vídeo</DialogTitle>
          <DialogDescription>Leve a agulha até o ponto e divida. Depois toque no pedaço ruim e apague. O que sobrar vira um vídeo novo.</DialogDescription>

          <div className="flex flex-col items-center gap-2">
            <div className="relative">
              <video ref={videoRef} src={src ?? undefined} playsInline preload="auto" className="aspect-[9/16] max-h-[36vh] rounded-[14px] bg-black object-contain"
                onLoadedMetadata={(event) => { const length = event.currentTarget.duration; if (Number.isFinite(length) && length > 0) { setDuration(length); setPieces(wholeVideo(length)); } }}
                onEnded={() => setPlaying(false)} onClick={toggle} />
              <button type="button" onClick={toggle} disabled={!pieces.length} aria-label={playing ? "Pausar" : "Tocar"}
                className="absolute left-1/2 top-1/2 inline-flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-40">
                {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
              </button>
            </div>
            <p className="text-sm tabular-nums text-white/80" data-testid="looks-cutter-clock">{clock(playhead)} / {seconds(total)}</p>
          </div>

          {duration <= 0 ? <p className="text-sm text-white/60">Abrindo o vídeo...</p> : (
            <div className="space-y-1">
              <div className="relative h-4 text-[10px] tabular-nums text-white/45" aria-hidden>
                {marks.map((mark) => <span key={mark} className="absolute -translate-x-1/2" style={{ left: `${(mark / total) * 100}%` }}>{mark}s</span>)}
              </div>
              <div ref={lineRef} role="slider" tabIndex={0} aria-label="Posição no vídeo" aria-valuemin={0} aria-valuemax={Math.round(total * 10) / 10} aria-valuenow={Math.round(playhead * 10) / 10}
                aria-valuetext={`${clock(playhead)} de ${seconds(total)} segundos`} onKeyDown={onKey}
                onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); pointAt(event.clientX); }}
                onPointerMove={(event) => { if (event.buttons === 1) pointAt(event.clientX); }}
                className="relative flex h-16 touch-none cursor-pointer gap-0.5 rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-white/60">
                {pieces.map((piece, index) => (
                  <div key={`${piece.start}-${piece.end}`} data-testid="looks-cutter-piece" data-selected={selected === index ? "sim" : "nao"}
                    style={{ flexGrow: piece.end - piece.start, flexBasis: 0 }}
                    className={`flex min-w-1 overflow-hidden rounded-[8px] bg-white/10 ${selected === index ? "ring-2 ring-inset ring-white" : "ring-1 ring-inset ring-white/15"}`}>
                    {thumbsOf(thumbs, piece).map((thumb) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={thumb.time} src={thumb.url} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
                    ))}
                  </div>
                ))}
                <span aria-hidden className="pointer-events-none absolute -top-1 bottom-[-4px] w-0.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]" style={{ left: `${total > 0 ? (playhead / total) * 100 : 0}%` }} />
              </div>
              <p className="pt-1 text-xs text-white/55">{selected === null ? "Toque em um pedaço da linha para escolher." : pieces.length > 1 ? `Pedaço ${selected + 1} de ${pieces.length} escolhido (${seconds(pieces[selected].end - pieces[selected].start)} s).` : "Divida o vídeo para poder apagar um pedaço."}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={split} disabled={!canSplit(pieces, playhead) || saving} className={tool}><Scissors className="size-4" /> Dividir aqui</button>
            <button type="button" onClick={remove} disabled={selected === null || pieces.length <= 1 || saving} className={tool}><Trash2 className="size-4" /> Apagar pedaço</button>
            <button type="button" onClick={undo} disabled={!history.length || saving} className={tool}><Undo2 className="size-4" /> Desfazer</button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="flex min-h-10 min-w-0 flex-1 basis-60 items-center gap-2 text-sm text-white/80">
              <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} className="size-4 shrink-0 accent-[#7B3FE4]" />
              Apagar o vídeo original depois de salvar
            </label>
            <button type="button" onClick={onClose} disabled={saving} className={quiet}>Cancelar</button>
            <button type="button" onClick={() => void save()} disabled={!changed || saving} className={primary}>
              {saving ? <><Loader2 className="size-4 animate-spin" /> Gravando o corte...</> : "Salvar corte"}
            </button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
