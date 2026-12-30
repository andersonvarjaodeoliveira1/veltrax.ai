"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { flowHomeUrl, rememberFlowAuthuser } from "@/lib/flow-url";

export type FlowAccount = { plan: string | null; credits: number | null; seenAt: number | null; version?: string | null; flowTabs?: number | null; email?: string | null };
/** unknown = ainda checando · no-extension = extensão não encontrada · logged-out = Flow aberto sem login · connected = conta conectada */
export type FlowState = "unknown" | "no-extension" | "logged-out" | "connected";

const SEEN_KEY = "gv-flow-seen-connected";
const SENT_EVERY_MS = 5 * 60 * 1000;
/** Sem a extensão, o site procura de novo a cada 3 s: quem acabou de instalar vê o passo virar em instantes, sem esperar os 30 s. */
export const SEARCH_EVERY_MS = 3000;
const CHECK_EVERY_MS = 30_000;

type AccountsReply = { accounts?: { id: string; label: string; authuser?: number | null }[]; active_id?: string | null; needs_switch?: boolean };
type StatusReply = { active_id?: string | null; switched?: boolean };

/** Quando o servidor troca a conta do Flow por falta de créditos, avisa qual é a vez agora. */
async function announceRotation(reply: Response, remember: (id: string) => boolean) {
  if (!reply.ok) return;
  const status = (await reply.json().catch(() => null)) as StatusReply | null;
  if (!status?.switched || !status.active_id) return;
  if (!remember(status.active_id)) return;
  let label = "outra conta";
  let authuser: number | null = null;
  try {
    const accounts = await fetch("/api/flow/accounts", { cache: "no-store" });
    if (accounts.ok) {
      const body = (await accounts.json()) as AccountsReply;
      const active = body.accounts?.find((item) => item.id === status.active_id);
      label = active?.label || label;
      authuser = typeof active?.authuser === "number" ? active.authuser : null;
    }
  } catch {
    // sem o rótulo da conta, o aviso usa "outra conta"
  }
  rememberFlowAuthuser(authuser);
  toast.info(`Os créditos da conta anterior acabaram. A vez agora é da conta "${label}".`, {
    duration: 15000,
    action: {
      label: authuser === null ? "Abrir o Flow" : `Abrir o Flow na conta ${authuser}`,
      onClick: () => window.open(flowHomeUrl(authuser), "_blank", "noopener"),
    },
  });
}

/** Pergunta à extensão se a conta do Flow está conectada, avisa o membro quando muda e informa o servidor (Admin). */
export function useFlowConnection(enabled: boolean, report = true) {
  const [state, setState] = useState<FlowState>("unknown");
  const [account, setAccount] = useState<FlowAccount>({ plan: null, credits: null, seenAt: null });
  const last = useRef<{ state: FlowState; sentAt: number; credits: number | null }>({ state: "unknown", sentAt: 0, credits: null });
  const announced = useRef<string>("");
  const askRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) return;
    let answered = false;

    const apply = (next: FlowState, info: FlowAccount) => {
      setState(next);
      setAccount(info);
      if (!report) { last.current.state = next; return; }
      const previous = last.current.state;
      const connected = next === "connected";
      if (connected && previous !== "connected") {
        let seen = false;
        try { seen = window.localStorage.getItem(SEEN_KEY) === "1"; window.localStorage.setItem(SEEN_KEY, "1"); } catch { /* storage unavailable */ }
        if (previous !== "unknown" || !seen) toast.success("Conta do Flow conectada ✓");
      } else if (!connected && previous === "connected") {
        toast.error(next === "logged-out" ? "A conta do Flow foi desconectada. Entre de novo no Flow." : "Não encontrei a extensão do Flow. Confira se ela está ligada no Chrome.");
      }
      // Avisa o servidor quando conecta, quando desconecta, de tempos em tempos e na hora em que os
      // créditos zeram (ou voltam, depois da troca de conta), para a vez passar assim que o limite chega.
      const disconnected = previous === "connected" && !connected;
      const due = connected && Date.now() - last.current.sentAt > SENT_EVERY_MS;
      const before = last.current.credits;
      const now = typeof info.credits === "number" ? info.credits : null;
      const zeroed = connected && now === 0 && before !== 0;
      const topped = connected && before === 0 && now !== null && now > 0;
      last.current.credits = now;
      if ((connected && previous !== "connected") || disconnected || due || zeroed || topped) {
        void fetch("/api/flow/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connected, plan: info.plan, credits: info.credits, account_email: info.email || null }),
        })
          .then((reply) =>
            announceRotation(reply, (id) => {
              if (announced.current === id) return false;
              announced.current = id;
              return true;
            }),
          )
          .catch(() => undefined);
        last.current.sentAt = Date.now();
      }
      last.current.state = next;
    };

    const onMessage = (event: MessageEvent) => {
      if ((event.origin && event.origin !== window.location.origin) || !event.data || event.data.source !== "clipgringa-flow" || event.data.type !== "status") return;
      answered = true;
      const d = event.data;
      const info: FlowAccount = { plan: d.plan ?? null, credits: typeof d.credits === "number" ? d.credits : null, seenAt: d.seenAt ?? null, version: typeof d.version === "string" ? d.version : null, flowTabs: typeof d.flowTabs === "number" ? d.flowTabs : null, email: typeof d.email === "string" ? d.email : null };
      // desconectada só quando a extensão leu um sinal claro de login pendente; sem leitura ainda = conectada
      apply(d.loggedIn === false ? "logged-out" : "connected", info);
    };

    let first = true;
    const ask = () => {
      answered = false;
      // na 1ª checagem a extensão ainda pode estar carregando: espera mais antes de dizer que não existe
      const wait = first ? 6000 : 2500;
      first = false;
      window.postMessage({ source: "clipgringa-page", type: "flow-status?" }, window.location.origin);
      window.setTimeout(() => { if (!answered) apply("no-extension", { plan: null, credits: null, seenAt: null }); }, wait);
    };

    // Procura rápido enquanto a extensão não aparece; com ela encontrada, confere no ritmo normal.
    let lastAsk = 0;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      const every = last.current.state === "no-extension" ? SEARCH_EVERY_MS : CHECK_EVERY_MS;
      if (Date.now() - lastAsk < every - 50) return;
      lastAsk = Date.now();
      ask();
    };
    const now = () => { lastAsk = Date.now(); ask(); };
    askRef.current = now;
    const onBack = () => { if (document.visibilityState === "visible" && last.current.state !== "connected" && Date.now() - lastAsk > 1000) now(); };

    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    now();
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      window.clearInterval(timer);
      askRef.current = () => undefined;
    };
  }, [enabled, report]);

  return { state, account, recheck: () => askRef.current() };
}
