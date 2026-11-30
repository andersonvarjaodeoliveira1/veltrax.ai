"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { tutorialDone } from "@/components/app/setup-tutorial";
import {
  OPEN_SUGGESTION_EVENT, SNOOZE_LATER_DAYS, SNOOZE_SENT_DAYS, SUGGESTION_AUTO, SUGGESTION_MAX,
  snoozeSuggestion, suggestionDue, suggestionWhatsAppUrl,
} from "@/lib/suggestion";

/** Espera a pessoa chegar na tela antes de abrir, e tenta de novo se houver outra janela por cima. */
export const FIRST_DELAY_MS = 12_000;
export const RETRY_DELAY_MS = 30_000;
const MAX_TRIES = 6;

function anotherDialogOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));
}

/**
 * Popup que pede ao membro o que melhorar e o que está com problema e abre o WhatsApp do dono com o texto pronto.
 * Abre sozinho para todos os usuários; volta em uma semana depois de "Agora não" e em 15 dias depois de enviar.
 */
export function SuggestionPopup({ enabled, email = "", waitTutorial = true }: { enabled: boolean; email?: string; waitTutorial?: boolean }) {
  const [open, setOpen] = useState(false);
  const [improve, setImprove] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const attempt = () => {
      if (!suggestionDue()) return;
      tries += 1;
      // Conta nova vê primeiro o tutorial; o popup não disputa a tela com ele nem com outra janela aberta.
      if ((!waitTutorial || tutorialDone()) && !anotherDialogOpen()) { setOpen(true); return; }
      if (tries < MAX_TRIES) timer = setTimeout(attempt, RETRY_DELAY_MS);
    };
    if (SUGGESTION_AUTO && suggestionDue()) timer = setTimeout(attempt, FIRST_DELAY_MS);
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SUGGESTION_EVENT, onOpen);
    return () => { if (timer) clearTimeout(timer); window.removeEventListener(OPEN_SUGGESTION_EVENT, onOpen); };
  }, [enabled, waitTutorial]);

  if (!open) return null;

  const ready = Boolean(improve.trim() || problem.trim());
  const later = () => { snoozeSuggestion(SNOOZE_LATER_DAYS); setOpen(false); };
  const sent = () => { snoozeSuggestion(SNOOZE_SENT_DAYS); setOpen(false); setImprove(""); setProblem(""); };

  return (
    <Dialog open onOpenChange={(value) => { if (!value) later(); }}>
      <DialogContent data-testid="suggestion-popup" className="max-w-lg bg-card">
        <DialogTitle>Ajude a melhorar o ClipGringa</DialogTitle>
        <DialogDescription>
          Conte o que podemos melhorar e o que está com problema. Ao enviar, o seu WhatsApp abre com o texto pronto para mandar direto para o Anderson.
        </DialogDescription>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="sugestao-melhorar">O que podemos melhorar?</Label>
            <Textarea id="sugestao-melhorar" value={improve} maxLength={SUGGESTION_MAX} rows={3} onChange={(event) => setImprove(event.target.value)} placeholder="Ex.: queria escolher o tamanho dos cortes" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="sugestao-problema">Alguma coisa está com problema?</Label>
            <Textarea id="sugestao-problema" value={problem} maxLength={SUGGESTION_MAX} rows={3} onChange={(event) => setProblem(event.target.value)} placeholder="Ex.: o corte ficou sem legenda" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {ready ? (
            <Button asChild className="bg-[#7B3FE4] text-white hover:bg-[#6B32D0]">
              <a href={suggestionWhatsAppUrl({ improve, problem, email })} target="_blank" rel="noopener noreferrer" onClick={sent}>Enviar pelo WhatsApp</a>
            </Button>
          ) : (
            <Button disabled className="bg-[#7B3FE4] text-white">Enviar pelo WhatsApp</Button>
          )}
          <Button type="button" variant="ghost" onClick={later}>Agora não</Button>
          {!ready && <p className="basis-full text-xs text-muted-foreground">Escreva em pelo menos um dos campos para enviar.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
