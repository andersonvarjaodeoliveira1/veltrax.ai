"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ClipboardCopy } from "lucide-react";
import { toast } from "sonner";

import { INFLUENCER_BASE_PROMPT, LOOK_POSES, lookVideoPrompt, type LookPose } from "@/lib/look-prompts";
import { card, quiet } from "./ui";

/** Galeria de prompts: as poses prontas de prova de roupa, para copiar e usar no Flow à mão ou marcar no fluxo. */
export function PromptGallery({ selected, onToggle }: { selected: string[]; onToggle: (id: string) => void }) {
  return (
    <section className="space-y-6" data-testid="looks-prompts">
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Poses de vídeo</h2>
          <p className="mt-1 text-sm text-white/60">Cada pose tem o prompt da foto de partida e o do vídeo de 8 segundos. Marque as que quer usar no fluxo ou copie para colar no Flow.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {LOOK_POSES.map((pose) => <PoseCard key={pose.id} pose={pose} on={selected.includes(pose.id)} onToggle={() => onToggle(pose.id)} />)}
        </div>
      </div>

      <div className={`${card} p-5`}>
        <h2 className="text-sm font-semibold text-white">Criar influencer</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/60">
          O caminho completo (rosto, voz e roteiro) fica no Avatar influencer, e o que você guardar lá em Meus modelos aparece aqui no fluxo. Se só precisa de um rosto novo, use este prompt de imagem.
        </p>
        <p className="mt-3 rounded-[12px] bg-black/30 p-3 text-xs leading-relaxed text-white/75">{INFLUENCER_BASE_PROMPT}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <CopyButton text={INFLUENCER_BASE_PROMPT} label="Copiar prompt" />
          <Link href="/influencer" className={quiet}>Abrir o Avatar influencer</Link>
        </div>
      </div>
    </section>
  );
}

function PoseCard({ pose, on, onToggle }: { pose: LookPose; on: boolean; onToggle: () => void }) {
  return (
    <article className={`${card} flex flex-col gap-3 p-4 ${on ? "ring-1 ring-inset ring-white/25" : ""}`} data-testid="looks-pose">
      <div>
        <h3 className="text-sm font-medium text-white">{pose.name}</h3>
        <p className="mt-1 text-sm leading-relaxed text-white/60">{pose.hint}</p>
      </div>
      <details className="text-xs text-white/70">
        <summary className="cursor-pointer text-white/60">Ver os prompts</summary>
        <p className="mt-2 font-medium text-white/80">Foto de partida</p>
        <p className="mt-1 leading-relaxed">{pose.image}</p>
        <p className="mt-2 font-medium text-white/80">Vídeo</p>
        <p className="mt-1 leading-relaxed">{lookVideoPrompt(pose)}</p>
      </details>
      <div className="mt-auto flex flex-wrap gap-2">
        <CopyButton text={lookVideoPrompt(pose)} label="Copiar prompt do vídeo" />
        <CopyButton text={pose.image} label="Copiar prompt da foto" />
        <button type="button" onClick={onToggle} aria-pressed={on} className={`${quiet} ${on ? "bg-white/10 text-white" : ""}`}>{on ? "No fluxo" : "Usar no fluxo"}</button>
      </div>
    </article>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone(true); window.setTimeout(() => setDone(false), 1600); } catch { toast.error("Não deu para copiar. Abra os prompts e copie à mão."); }
  }
  return (
    <button type="button" onClick={() => void copy()} className={quiet}>
      {done ? <Check className="size-4" /> : <ClipboardCopy className="size-4" />} {done ? "Copiado" : label}
    </button>
  );
}
