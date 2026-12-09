"use client";

import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { dataUrlToFile, videoFrames } from "@/lib/influencer-models";
import type { Presenter } from "@/components/app/presenter-choice";

/** O que pode mudar nas variações. O que não está marcado fica igual ao vídeo modelo. */
export type SwapAxis = "person" | "outfit" | "setting";
export const SWAP_AXES: SwapAxis[] = ["person", "outfit", "setting"];
export const DEFAULT_SWAP: SwapAxis[] = ["person"];

/** O formato visual do vídeo modelo, lido de alguns quadros (em inglês para os prompts, em português para a tela). */
export type ModelVisual = {
  gender: Presenter; person: string; outfit: string; outfit_color: string; setting: string; framing: string; action: string; style: string;
  setting_pt: string; framing_pt: string; action_pt: string; person_pt: string;
};
export type ModelRead = { visual: ModelVisual | null; gender: Presenter; reading: boolean };

const TEXT_KEYS = ["person", "outfit", "outfit_color", "setting", "framing", "action", "style", "setting_pt", "framing_pt", "action_pt", "person_pt"] as const;

export function cleanVisual(raw: unknown): ModelVisual | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const text = Object.fromEntries(TEXT_KEYS.map((key) => [key, typeof data[key] === "string" ? (data[key] as string).slice(0, 300) : ""])) as Omit<ModelVisual, "gender">;
  if (!text.setting && !text.framing && !text.action) return null;
  return { ...text, gender: data.gender === "woman" || data.gender === "man" ? data.gender : "" };
}

/**
 * Olha alguns quadros do vídeo modelo e devolve o formato visual dele: cenário, enquadramento, o que acontece e quem aparece.
 * É o que deixa a modelagem trocar só a pessoa, só a cor da roupa ou só o cenário, mantendo o resto igual ao modelo.
 */
export function useModelLook(file: File | null): ModelRead {
  const [read, setRead] = useState<ModelRead>({ visual: null, gender: "", reading: false });
  useEffect(() => {
    setRead({ visual: null, gender: "", reading: false });
    if (!file || !file.type.startsWith("video/")) return;
    let cancelled = false;
    setRead({ visual: null, gender: "", reading: true });
    void (async () => {
      let visual: ModelVisual | null = null;
      try {
        const frames = await videoFrames(file, 6, 512);
        if (frames.length && !cancelled) {
          const form = new FormData();
          await Promise.all(frames.map(async (src, n) => form.append("images", await dataUrlToFile(src), `quadro-${n + 1}.jpg`)));
          const response = await fetch("/api/multiplier/clone/video-look", { method: "POST", body: form });
          const data = await response.json().catch(() => null);
          if (response.ok) visual = cleanVisual(data?.visual);
        }
      } catch { /* sem leitura: a modelagem segue só pela fala, como antes */ }
      if (!cancelled) setRead({ visual, gender: visual?.gender ?? "", reading: false });
    })();
    return () => { cancelled = true; };
  }, [file]);
  return read;
}

const AXIS: Record<SwapAxis, { label: string; changed: string; kept: string }> = {
  person: { label: "Pessoa", changed: "a pessoa", kept: "o tipo de pessoa" },
  outfit: { label: "Cor da roupa", changed: "a cor da roupa", kept: "a roupa" },
  setting: { label: "Cenário", changed: "o cenário", kept: "o cenário" },
};

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`);

/** Frase que diz o que muda e o que fica igual ao modelo, com o que está marcado. */
export function swapSummary(value: SwapAxis[]): string {
  const changed = SWAP_AXES.filter((axis) => value.includes(axis)).map((axis) => AXIS[axis].changed);
  const kept = [...SWAP_AXES.filter((axis) => !value.includes(axis)).map((axis) => AXIS[axis].kept), "o enquadramento", "os gestos"];
  const head = changed.length ? `Muda ${list(changed)}.` : "Nada muda: as variações ficam com a mesma cara do modelo.";
  return `${head} Ficam iguais ao modelo: ${list(kept)}.`;
}

/** Mostra o que a IA viu no vídeo modelo e deixa marcar o que muda nas variações (pessoa, cor da roupa, cenário). */
export function ModelLookChoice({ visual, value, onChange }: { visual: ModelVisual | null; value: SwapAxis[]; onChange: (value: SwapAxis[]) => void }) {
  if (!visual) return null;
  const seen = [["Cenário", visual.setting_pt], ["Enquadramento", visual.framing_pt], ["O que acontece", visual.action_pt], ["Quem aparece", visual.person_pt]].filter(([, text]) => text);
  const toggle = (axis: SwapAxis) => onChange(SWAP_AXES.filter((item) => (item === axis ? !value.includes(axis) : value.includes(item))));
  return (
    <div data-testid="model-look" className="space-y-3 rounded-[14px] border border-border p-3">
      <p className="flex items-center gap-2 text-sm font-medium"><Eye className="size-4 text-[#A98BFF]" />O que eu vi no vídeo modelo</p>
      {seen.length > 0 && (
        <dl className="space-y-1 text-sm">
          {seen.map(([name, text]) => (
            <div key={name} className="flex flex-wrap gap-x-2"><dt className="text-muted-foreground">{name}:</dt><dd className="min-w-0 flex-1 break-words">{text}</dd></div>
          ))}
        </dl>
      )}
      <div className="space-y-2">
        <p className="text-sm font-medium">O que muda no seu vídeo?</p>
        <div role="group" aria-label="O que muda no seu vídeo" className="flex flex-wrap gap-2">
          {SWAP_AXES.map((axis) => (
            <button key={axis} type="button" aria-pressed={value.includes(axis)} onClick={() => toggle(axis)}
              className={`min-h-10 rounded-full border px-4 py-1.5 text-sm ${value.includes(axis) ? "border-transparent bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>
              {AXIS[axis].label}
            </button>
          ))}
        </div>
        <p data-testid="swap-summary" className="text-sm">{swapSummary(value)}</p>
        <p className="text-xs text-muted-foreground">Vale para as variações que você gerar a partir de agora. Com “Meus avatares”, a pessoa e a roupa são as que você escreveu neles.</p>
      </div>
    </div>
  );
}
