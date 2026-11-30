/** Popup de sugestões (pedido do dono em 30/11): o membro escreve o que melhorar e o que está com problema e manda pelo WhatsApp do dono. */

export const SUGGESTION_WHATSAPP = "5511913142143";
/** Guarda até quando o popup fica quieto neste navegador (milissegundos). */
export const SUGGESTION_KEY = "cg-sugestao-ate";
export const OPEN_SUGGESTION_EVENT = "cg-abrir-sugestao";
/** Os testes e2e desligam a abertura automática para o popup não cobrir as outras telas. */
export const SUGGESTION_AUTO = process.env.NEXT_PUBLIC_SUGGESTION_POPUP !== "off";

export const SUGGESTION_MAX = 700;
/** Depois de "Agora não" o popup volta em uma semana; depois de enviar, em 15 dias. */
export const SNOOZE_LATER_DAYS = 7;
export const SNOOZE_SENT_DAYS = 15;

const DAY = 24 * 60 * 60 * 1000;

export function suggestionDue(now = Date.now()): boolean {
  try {
    const until = Number(window.localStorage.getItem(SUGGESTION_KEY) ?? 0);
    return !Number.isFinite(until) || now >= until;
  } catch {
    return true;
  }
}

export function snoozeSuggestion(days: number, now = Date.now()): void {
  try { window.localStorage.setItem(SUGGESTION_KEY, String(now + days * DAY)); } catch { /* sem armazenamento: o popup volta na próxima visita */ }
}

/** Monta a mensagem que abre pronta no WhatsApp do dono. Campo vazio não entra. */
export function suggestionMessage({ improve, problem, email }: { improve: string; problem: string; email?: string }): string {
  const parts = ["Sugestão para o ClipGringa"];
  if (improve.trim()) parts.push(`O que melhorar: ${improve.trim()}`);
  if (problem.trim()) parts.push(`O que está com problema: ${problem.trim()}`);
  if (email?.trim()) parts.push(`Conta: ${email.trim()}`);
  return parts.join("\n\n");
}

export function suggestionWhatsAppUrl(fields: { improve: string; problem: string; email?: string }): string {
  return `https://wa.me/${SUGGESTION_WHATSAPP}?text=${encodeURIComponent(suggestionMessage(fields))}`;
}
