"use client";

import { useEffect, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { primary, quiet } from "./ui";

/** Guardado no navegador depois que a pessoa vê o passo a passo uma vez. */
export const LOOKS_GUIDE_KEY = "cg-looks-guia-visto";
export function looksGuideSeen(): boolean {
  try { return window.localStorage.getItem(LOOKS_GUIDE_KEY) === "1"; } catch { return true; }
}

type Step = { title: string; what: string; tip: string; href: string; go: string };

/** O caminho inteiro do Looks, da foto do produto ao vídeo postado, em cinco passos. */
export const LOOKS_GUIDE_STEPS: Step[] = [
  {
    title: "Solte a foto do produto",
    what: "Na página Fluxo, solte, cole ou escolha a foto do produto. A influencer e as poses já vêm escolhidas. Aperte Enviar ao Flow.",
    tip: "Precisa da extensão do ClipGringa ligada e do Google Flow aberto no Chrome. Se faltar, a fila mostra o botão Conectar ao Flow.",
    href: "/looks", go: "Abrir o Fluxo",
  },
  {
    title: "Espere o Flow criar os vídeos",
    what: "Deixe a aba do ClipGringa e a do Flow abertas. Cada vídeo pronto aparece sozinho na Galeria.",
    tip: "Os vídeos são criados na sua conta do Google Flow, com os seus créditos.",
    href: "/looks/galeria", go: "Abrir a Galeria",
  },
  {
    title: "Confira e corte o que ficou ruim",
    what: "Na Galeria, aperte Comparar para ver o vídeo ao lado da foto do produto. Se um pedaço ficou estranho, aperte Cortar, divida na agulha e apague o pedaço.",
    tip: "O corte vira um vídeo novo. O original continua na galeria.",
    href: "/looks/galeria", go: "Abrir a Galeria",
  },
  {
    title: "Monte o lote de postagem",
    what: "Na página Postagem, aperte Criar lote com os vídeos prontos. Depois abra Conteúdo e escreva a legenda.",
    tip: "Um lote é a fila de vídeos para postar. Você tira ou põe vídeos quando quiser.",
    href: "/looks/postagem", go: "Abrir a Postagem",
  },
  {
    title: "Leve para o celular e poste",
    what: "Abra o lote no celular pelo QR code, ou copie os vídeos pelo cabo USB (Android). No TikTok, cole a legenda, adicione o produto pelo ID e publique. Volte e toque em Postei, próximo.",
    tip: "Quem publica é você. O ClipGringa organiza a fila e marca o que já foi postado.",
    href: "/looks/postagem", go: "Abrir a Postagem",
  },
];

/**
 * Passo a passo do Looks (pedido do dono em 29/12: "coloca um tutorial e deixa fácil para o membro usar").
 * Abre sozinho na primeira visita e volta pelo botão "Como usar" de qualquer página do Looks.
 */
export function LooksGuide({ open, onClose, onGo }: { open: boolean; onClose: () => void; onGo: (href: string) => void }) {
  const [index, setIndex] = useState(0);
  useEffect(() => { if (open) setIndex(0); }, [open]);
  if (!open) return null;
  const step = LOOKS_GUIDE_STEPS[index];
  const last = index === LOOKS_GUIDE_STEPS.length - 1;

  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent className="max-w-lg bg-card" data-testid="looks-guide">
        <DialogTitle>Como usar o Looks, passo {index + 1} de {LOOKS_GUIDE_STEPS.length}</DialogTitle>
        <DialogDescription className="sr-only">Da foto do produto ao vídeo postado, em cinco passos.</DialogDescription>
        <div className="flex gap-1" aria-hidden>
          {LOOKS_GUIDE_STEPS.map((item, position) => <span key={item.title} className={`h-1 flex-1 rounded-full ${position <= index ? "bg-white/70" : "bg-white/10"}`} />)}
        </div>
        <div className="space-y-3 text-sm leading-relaxed">
          <p className="text-base font-medium text-white">{step.title}</p>
          <p className="text-white/85">{step.what}</p>
          <p className="rounded-[12px] border border-white/10 bg-white/5 p-3 text-xs text-white/70">{step.tip}</p>
          <button type="button" onClick={() => { onGo(step.href); onClose(); }} className={quiet}>{step.go}</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {index > 0 ? <button type="button" onClick={() => setIndex(index - 1)} className={quiet}>Voltar</button> : null}
          {last
            ? <button type="button" onClick={onClose} className={primary}>Entendi</button>
            : <button type="button" onClick={() => setIndex(index + 1)} className={primary}>Próximo</button>}
          {!last ? <button type="button" onClick={onClose} className="ml-auto min-h-10 text-xs text-white/60 underline-offset-2 hover:underline">Pular</button> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
