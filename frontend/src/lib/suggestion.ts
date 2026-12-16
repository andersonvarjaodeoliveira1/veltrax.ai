/**
 * Popup de sugestões (pedido do dono em 30/11): o membro escreve o que melhorar e o que está com problema.
 * Desde 16/12 o envio vai para o e-mail do dono (o servidor guarda e encaminha); o WhatsApp ficou como segunda opção.
 */

export const SUGGESTION_WHATSAPP = "5511913142143";
/** Guarda até quando o popup fica quieto neste navegador (milissegundos). */
export const SUGGESTION_KEY = "cg-sugestao-ate";
export const OPEN_SUGGESTION_EVENT = "cg-abrir-sugestao";
/** Os testes e2e desligam a abertura automática para o popup não cobrir as outras telas. */
export const SUGGESTION_AUTO = process.env.NEXT_PUBLIC_SUGGESTION_POPUP !== "off";

export const SUGGESTION_MAX = 1500;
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

export type SuggestionFields = { improve: string; problem: string; email?: string; source?: "popup" | "pagina"; page?: string; site?: string };

/** Manda o feedback para o servidor, que guarda e envia para o e-mail do dono. Devolve a mensagem de erro, ou "" se deu certo. */
export async function sendSuggestion(fields: SuggestionFields): Promise<string> {
  try {
    const response = await fetch("/api/member-feedback", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, improve: fields.improve.trim(), problem: fields.problem.trim() }),
    });
    if (response.ok) return "";
    const data = (await response.json().catch(() => ({}))) as { detail?: unknown };
    return typeof data.detail === "string" ? data.detail : "Não deu para enviar agora. Tente de novo em instantes.";
  } catch {
    return "Não deu para enviar agora. Confira a internet e tente de novo.";
  }
}
