"use client";

import { useMemo, useState } from "react";
import { Check, Download, Scissors, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { looksApi, productImageUrl, resultFileUrl, type LookItem, type LookReview } from "@/lib/looks-api";
import { card, chip, primary, quiet } from "./ui";
import { VideoCutter } from "./video-cutter";

type Status = "todos" | "nao-postados" | "postados" | "descartados";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

/** Galeria: os vídeos e as fotos que voltaram do Flow, por influencer, com a foto do produto ao lado e a marca de postado. */
export function LookGallery({ items, error, onChanged, onOpenFlow, onOpenPosting }: { items: LookItem[] | null; error: string; onChanged: () => void; onOpenFlow: () => void; onOpenPosting?: () => void }) {
  const [kind, setKind] = useState<"video" | "image">("video");
  const [status, setStatus] = useState<Status>("todos");
  const [influencer, setInfluencer] = useState("");
  const [compare, setCompare] = useState<LookItem | null>(null);
  const [cutting, setCutting] = useState<LookItem | null>(null);
  const [confirm, setConfirm] = useState("");
  const names = useMemo(() => [...new Set((items ?? []).map((item) => item.influencer).filter(Boolean))].sort(), [items]);
  const ofKind = (items ?? []).filter((item) => item.kind === kind);
  const shown = ofKind.filter((item) => (!influencer || item.influencer === influencer)
    && (status === "todos" ? item.review !== "rejected" : status === "descartados" ? item.review === "rejected" : status === "postados" ? item.posted && item.review !== "rejected" : !item.posted && item.review !== "rejected"));

  async function mark(item: LookItem, fields: { posted?: boolean; review?: LookReview }) {
    try { await looksApi.mark(item.id, fields); onChanged(); } catch (e) { toast.error((e as Error).message); }
  }
  async function remove(item: LookItem) {
    setConfirm("");
    try {
      const response = await fetch(`/api/multiplier/flow-videos/${item.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Não deu para apagar agora. Tente de novo.");
      onChanged();
    } catch (e) { toast.error((e as Error).message); }
  }

  const ready = (items ?? []).filter((item) => item.kind === "video" && !item.posted && item.review !== "rejected").length;

  return (
    <section className="space-y-4" data-testid="looks-gallery">
      {ready > 0 && onOpenPosting ? (
        <div className={`${card} flex flex-wrap items-center gap-3 p-4`} data-testid="looks-ready">
          <p className="min-w-0 flex-1 text-sm text-white/85">{ready === 1 ? "1 vídeo pronto para postar." : `${ready} vídeos prontos para postar.`} Monte o lote e leve para o celular.</p>
          <button type="button" onClick={onOpenPosting} className={quiet}>Montar lote de postagem</button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1" role="group" aria-label="Tipo">
          <button type="button" aria-pressed={kind === "video"} onClick={() => setKind("video")} className={chip(kind === "video")}>Vídeos</button>
          <button type="button" aria-pressed={kind === "image"} onClick={() => setKind("image")} className={chip(kind === "image")}>Imagens</button>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Situação">
          {([["todos", "Todos"], ["nao-postados", "Não postados"], ["postados", "Postados"], ["descartados", "Descartados"]] as const).map(([id, text]) => (
            <button key={id} type="button" aria-pressed={status === id} onClick={() => setStatus(id)} className={chip(status === id)}>{text}</button>
          ))}
        </div>
        {names.length > 0 ? (
          <select value={influencer} onChange={(event) => setInfluencer(event.target.value)} aria-label="Influencer" className="min-h-10 rounded-full border border-white/15 bg-transparent px-4 text-sm text-white/80">
            <option value="">Todas as influencers</option>
            {names.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : null}
      </div>

      {error ? <p className="rounded-[14px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-4 text-sm text-white/85">Não consegui carregar a galeria: {error}</p> : null}
      {items === null && !error ? <div className={`${card} h-40 animate-pulse`} aria-label="Carregando a galeria" /> : null}
      {items && items.length === 0 ? (
        <div className={`${card} p-6`}>
          <p className="text-sm font-medium text-white">Nenhum resultado ainda</p>
          <p className="mt-1 text-sm leading-relaxed text-white/70">Os vídeos e as fotos aparecem aqui sozinhos quando o Flow termina cada look enviado pelo fluxo.</p>
          <button type="button" onClick={onOpenFlow} className={`${primary} mt-4`}>Montar um fluxo</button>
        </div>
      ) : null}
      {items && items.length > 0 && shown.length === 0 ? <p className={`${card} p-5 text-sm text-white/70`}>Nada com esse filtro. Troque a situação ou a influencer.</p> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((item) => (
          <article key={item.id} className={`${card} flex flex-col overflow-hidden`} data-testid="looks-result">
            <div className="relative">
              {item.kind === "video"
                ? <video src={resultFileUrl(item.id)} controls preload="metadata" playsInline className="aspect-[9/16] w-full bg-black object-cover" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={resultFileUrl(item.id)} alt={`Imagem de ${item.product.name}`} loading="lazy" className="aspect-[9/16] w-full bg-black/40 object-cover" />}
              <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-[11px] text-white">{item.review === "rejected" ? "Descartado" : item.posted ? "Postado" : "Não postado"}</span>
              {item.product.has_image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={productImageUrl(item.product.id)} alt="" loading="lazy" className="absolute bottom-2 left-2 h-16 w-12 rounded-[8px] border border-white/40 bg-black/40 object-cover" />
              ) : null}
            </div>
            <div className="flex flex-1 flex-col gap-2 p-3">
              <p className="line-clamp-2 text-sm leading-snug text-white">{item.product.name}</p>
              <p className="text-xs text-white/55">{[item.influencer, when(item.created_at)].filter(Boolean).join(", ")}{item.review === "approved" ? ", aprovado" : ""}{item.cut ? ", cortado" : ""}</p>
              <div className="mt-auto grid gap-1.5 pt-1">
                {item.review === "rejected" ? (
                  <button type="button" onClick={() => void mark(item, { review: "" })} className="inline-flex min-h-10 items-center justify-center rounded-full border border-white/15 px-3 text-xs text-white/80">Voltar para a galeria</button>
                ) : (
                  <button type="button" onClick={() => void mark(item, { posted: !item.posted })} aria-pressed={item.posted}
                    className={`inline-flex min-h-10 items-center justify-center rounded-full px-3 text-xs ${item.posted ? "border border-white/15 text-white/80" : "bg-[#7B3FE4] font-semibold text-white"}`}>
                    {item.posted ? "Desmarcar postado" : "Marcar como postado"}
                  </button>
                )}
                {item.kind === "video" && item.review !== "rejected" ? (
                  <button type="button" onClick={() => setCutting(item)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-white/15 px-3 text-xs text-white/80"><Scissors className="size-3.5" /> Cortar</button>
                ) : null}
                <div className="flex gap-1.5">
                  {item.product.has_image ? <button type="button" onClick={() => setCompare(item)} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-white/15 px-3 text-xs text-white/80">Comparar</button> : <span className="flex-1" />}
                  <a href={resultFileUrl(item.id, true)} aria-label={`Baixar ${item.file}`} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70"><Download className="size-3.5" /></a>
                  {confirm === item.id
                    ? <button type="button" onClick={() => void remove(item)} className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-[#E5484D]/60 px-3 text-xs text-[#FF8A8E]">Apagar mesmo</button>
                    : <button type="button" onClick={() => setConfirm(item.id)} aria-label={`Apagar ${item.file}`} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70"><Trash2 className="size-3.5" /></button>}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      <VideoCutter item={cutting} onClose={() => setCutting(null)} onSaved={onChanged} />

      <Dialog open={Boolean(compare)} onOpenChange={(open) => { if (!open) setCompare(null); }}>
        {compare ? (
          <DialogContent className="max-w-3xl bg-card" data-testid="looks-compare">
            <DialogTitle>Comparar e aprovar</DialogTitle>
            <DialogDescription>À esquerda a foto do produto, à direita o que o Flow criou. Confira se a roupa é a mesma antes de postar.</DialogDescription>
            <div className="grid grid-cols-2 gap-3">
              <figure className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={productImageUrl(compare.product.id)} alt={`Foto do produto ${compare.product.name}`} className="aspect-[3/4] w-full rounded-[12px] bg-black/40 object-contain" />
                <figcaption className="text-xs text-muted-foreground">Produto</figcaption>
              </figure>
              <figure className="space-y-1">
                {compare.kind === "video"
                  ? <video src={resultFileUrl(compare.id)} controls playsInline className="aspect-[3/4] w-full rounded-[12px] bg-black object-contain" />
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={resultFileUrl(compare.id)} alt="Resultado do Flow" className="aspect-[3/4] w-full rounded-[12px] bg-black/40 object-contain" />}
                <figcaption className="text-xs text-muted-foreground">Resultado{compare.influencer ? ` com ${compare.influencer}` : ""}</figcaption>
              </figure>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { void mark(compare, { review: "approved" }); setCompare(null); }} className={primary}><Check className="size-4" /> Aprovar</button>
              <button type="button" onClick={() => { void mark(compare, { review: "rejected" }); setCompare(null); }} className={quiet}><X className="size-4" /> Descartar</button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}
