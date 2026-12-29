"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Armchair,
  ArrowDownUp,
  Camera,
  Check,
  ChevronDown,
  ClipboardCopy,
  DoorOpen,
  Footprints,
  Image as ImageIcon,
  Play,
  RotateCcw,
  RotateCw,
  ScanSearch,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { INFLUENCER_BASE_PROMPT, LOOK_POSES, lookVideoPrompt, type LookPose } from "@/lib/look-prompts";
import { quiet } from "./ui";

/** Ícone de cada pose, para a vitrine ficar fácil de bater o olho. */
const POSE_ICONS: Record<string, LucideIcon> = {
  "espelho-zoom": Camera,
  "espelho-costas": RotateCcw,
  "agacha-levanta": ArrowDownUp,
  "giro": RotateCw,
  "caminhada": Footprints,
  "detalhe": ScanSearch,
  "provador": DoorOpen,
  "sentada": Armchair,
};

/** Galeria de prompts: as poses prontas de prova de roupa, para copiar e usar no Flow à mão ou marcar no fluxo. */
export function PromptGallery({ selected, onToggle }: { selected: string[]; onToggle: (id: string) => void }) {
  const chosen = LOOK_POSES.filter((pose) => selected.includes(pose.id)).length;
  return (
    <section className="space-y-6" data-testid="looks-prompts">
      <div className="rounded-[22px] border border-white/10 bg-[radial-gradient(120%_140%_at_0%_0%,rgba(123,63,228,0.22),transparent_55%),linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#7b3fe4]/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#c9b8ff]">
              <Sparkles className="size-3.5" /> Passo a passo
            </span>
            <h2 className="mt-3 text-lg font-semibold tracking-tight text-white">Poses de vídeo</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-white/60">
              Cada pose vem com o prompt da foto de partida e o do vídeo de 8 segundos. Marque as que quer no fluxo ou copie para colar no Flow.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-black/25 px-3 py-1.5 text-xs text-white/70">
            <Check className="size-3.5 text-[#a98bff]" />
            {chosen === 0 ? "Nenhuma marcada ainda" : `${chosen} de ${LOOK_POSES.length} no fluxo`}
          </span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {LOOK_POSES.map((pose) => (
          <PoseCard key={pose.id} pose={pose} on={selected.includes(pose.id)} onToggle={() => onToggle(pose.id)} />
        ))}
      </div>

      <div className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[linear-gradient(180deg,rgba(139,92,246,0.16),rgba(255,255,255,0.02))] p-5">
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-[#8B5CF6] to-[#7B3FE4] text-white shadow-[0_10px_28px_-12px_#7B3FE4]">
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-white">Criar influencer</h2>
            <p className="mt-1 text-sm leading-relaxed text-white/60">
              O caminho completo (rosto, voz e roteiro) fica no Avatar influencer, e o que você guardar lá em Meus modelos aparece aqui no fluxo. Se só precisa de um rosto novo, use este prompt de imagem.
            </p>
          </div>
        </div>
        <p className="mt-4 rounded-[14px] border border-white/5 bg-black/35 p-3.5 text-xs leading-relaxed text-white/75">{INFLUENCER_BASE_PROMPT}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <CopyButton text={INFLUENCER_BASE_PROMPT} label="Copiar prompt" />
          <Link href="/influencer" className={quiet}>Abrir o Avatar influencer</Link>
        </div>
      </div>
    </section>
  );
}

function PoseCard({ pose, on, onToggle }: { pose: LookPose; on: boolean; onToggle: () => void }) {
  const Icon = POSE_ICONS[pose.id] ?? Camera;
  return (
    <article
      className={`group relative flex flex-col rounded-[20px] border p-4 transition-colors ${
        on
          ? "border-[#a98bff]/50 bg-[linear-gradient(180deg,rgba(139,92,246,0.20),rgba(123,63,228,0.06))] shadow-[0_18px_40px_-28px_#7B3FE4]"
          : "border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015))] hover:border-white/20"
      }`}
      data-testid="looks-pose"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`grid size-10 shrink-0 place-items-center rounded-[14px] transition-colors ${
            on ? "bg-[#7B3FE4] text-white" : "bg-[#7b3fe4]/15 text-[#c4b5fd] group-hover:bg-[#7b3fe4]/25"
          }`}
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-white">{pose.name}</h3>
          <p className="mt-1 text-sm leading-relaxed text-white/55">{pose.hint}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/10 bg-black/25 px-2 py-0.5 text-[11px] tabular-nums text-white/55">8 s</span>
      </div>

      <details className="group/details mt-3 rounded-[14px] border border-white/5 bg-black/25 text-xs text-white/70 open:bg-black/35">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[13px] text-white/70 [&::-webkit-details-marker]:hidden">
          Ver os prompts
          <ChevronDown className="size-4 shrink-0 text-white/45 transition-transform group-open/details:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-3 border-t border-white/5 px-3 py-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">
              <ImageIcon className="size-3.5" /> Foto de partida
            </p>
            <p className="mt-1.5 leading-relaxed text-white/75">{pose.image}</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">
              <Play className="size-3.5" /> Vídeo
            </p>
            <p className="mt-1.5 leading-relaxed text-white/75">{lookVideoPrompt(pose)}</p>
          </div>
        </div>
      </details>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={on}
          className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition-colors ${
            on ? "bg-[#7B3FE4] text-white shadow-[0_10px_24px_-14px_#7B3FE4]" : "border border-white/15 text-white/80 hover:bg-white/5"
          }`}
        >
          {on ? <Check className="size-4" /> : null}
          {on ? "No fluxo" : "Usar no fluxo"}
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          <CopyButton text={lookVideoPrompt(pose)} label="Copiar prompt do vídeo" compact />
          <CopyButton text={pose.image} label="Copiar prompt da foto" compact />
        </div>
      </div>
    </article>
  );
}

export function CopyButton({ text, label, compact = false }: { text: string; label: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone(true); window.setTimeout(() => setDone(false), 1600); } catch { toast.error("Não deu para copiar. Abra os prompts e copie à mão."); }
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={label}
      title={label}
      className={
        compact
          ? `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-xs text-white/70 transition-colors hover:border-white/25 hover:text-white ${done ? "text-[#a98bff]" : ""}`
          : quiet
      }
    >
      {done ? <Check className="size-4" /> : <ClipboardCopy className="size-4" />} {done ? "Copiado" : compact ? (label.includes("vídeo") ? "Vídeo" : "Foto") : label}
    </button>
  );
}
