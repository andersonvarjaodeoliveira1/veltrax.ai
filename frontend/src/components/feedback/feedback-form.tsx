"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SUGGESTION_MAX, sendSuggestion } from "@/lib/suggestion";

/**
 * Formulário da página pública /feedback (o link que vai no e-mail dos assinantes). Não pede login:
 * quem está com sessão aberta é identificado pelo servidor; quem não está pode deixar o e-mail para receber resposta.
 */
export function FeedbackForm({ signedIn = false }: { signedIn?: boolean }) {
  const [improve, setImprove] = useState("");
  const [problem, setProblem] = useState("");
  const [email, setEmail] = useState("");
  const [site, setSite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const ready = Boolean(improve.trim() || problem.trim());

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError("");
    const problemFound = await sendSuggestion({ improve, problem, email: email.trim(), source: "pagina", page: "/feedback", site });
    setSending(false);
    if (problemFound) { setError(problemFound); return; }
    setDone(true);
  };

  if (done) {
    return (
      <div data-testid="feedback-done" role="status" className="rounded-lg bg-[#F4F4F6] p-5">
        <p className="text-base font-semibold text-[#171717]">Recebido, obrigado</p>
        <p className="mt-1 text-sm leading-relaxed text-[#525252]">O seu feedback foi enviado para o Anderson. Ele lê todos e usa para decidir o que arrumar primeiro.</p>
      </div>
    );
  }

  return (
    <form data-testid="feedback-form" onSubmit={(event) => void submit(event)} className="grid gap-5" noValidate>
      <div className="grid gap-2">
        <Label htmlFor="feedback-melhorar">O que podemos melhorar?</Label>
        <Textarea id="feedback-melhorar" value={improve} maxLength={SUGGESTION_MAX} rows={4} onChange={(event) => setImprove(event.target.value)} placeholder="Ex.: queria escolher o tamanho dos cortes" className="border-[#D4D4D8] bg-white text-[#171717]" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="feedback-problema">Alguma coisa está com problema?</Label>
        <Textarea id="feedback-problema" value={problem} maxLength={SUGGESTION_MAX} rows={4} onChange={(event) => setProblem(event.target.value)} placeholder="Ex.: não consegui entrar, ou o corte ficou sem legenda" className="border-[#D4D4D8] bg-white text-[#171717]" />
      </div>
      {!signedIn && (
        <div className="grid gap-2">
          <Label htmlFor="feedback-email">Seu e-mail (opcional)</Label>
          <Input id="feedback-email" type="email" inputMode="email" autoComplete="email" value={email} maxLength={255} onChange={(event) => setEmail(event.target.value)} placeholder="voce@exemplo.com" className="h-11 border-[#D4D4D8] bg-white text-[#171717]" />
          <p className="text-xs text-[#737373]">Só para o Anderson conseguir te responder.</p>
        </div>
      )}
      {/* Campo-isca: fica fora da tela e do teclado; só robô preenche, e aí nada é enviado. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="feedback-site">Site</label>
        <input id="feedback-site" name="site" type="text" tabIndex={-1} autoComplete="off" value={site} onChange={(event) => setSite(event.target.value)} />
      </div>
      {error ? <p role="alert" className="text-sm text-[#DC2626]">{error}</p> : null}
      <div>
        <Button type="submit" disabled={!ready || sending} className="h-12 bg-[#7B3FE4] px-6 text-[15px] font-semibold text-white hover:bg-[#6A32CC]">
          {sending ? "Enviando..." : "Enviar feedback"}
        </Button>
        {!ready && <p className="mt-2 text-xs text-[#737373]">Escreva em pelo menos um dos campos para enviar.</p>}
      </div>
    </form>
  );
}
