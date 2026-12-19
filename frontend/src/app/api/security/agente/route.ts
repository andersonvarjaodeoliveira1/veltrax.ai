import { NextResponse } from "next/server";

import { guardToken } from "@/lib/ai-agents";
import { sourceProbeHit } from "@/lib/source-probe";
import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

export const dynamic = "force-dynamic";

// O que cada motivo vira: com conta (aviso ou bloqueio da conta) e sem conta (alerta ou bloqueio do endereço).
// "sondagem" (.env, .git, wp-admin) e "codigo" (caça ao código do site) entraram em 18/12.
const KIND: Record<string, { account: "ai_agent" | "ai_probe" | null; visit: "ai_visit" | "ai_probe_visit" | "probe_visit" | "source_probe_visit" }> = {
  agente_assinado: { account: "ai_agent", visit: "ai_visit" },
  agente_ia: { account: "ai_agent", visit: "ai_visit" },
  isca: { account: "ai_probe", visit: "ai_probe_visit" },
  sondagem: { account: "ai_probe", visit: "probe_visit" },
  // Com conta, pedido de mapa do código pode ser o navegador com as ferramentas abertas (isso já tem o aviso próprio).
  codigo: { account: null, visit: "source_probe_visit" },
};
const refused = () => new NextResponse("Forbidden", { status: 403, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, noai, noimageai" } });

/**
 * Destino interno dos pedidos de robôs e agentes de IA (o middleware reescreve para cá; ninguém chega direto).
 * Registra quem foi e sempre recusa. Se o robô estava usando a conta de um membro, a conta é bloqueada na hora
 * (agente de IA) ou leva um aviso (arquivo-isca), e o administrador recebe o alerta por e-mail.
 * Sem conta, quem pede a isca, um arquivo de invasor ou vários arquivos de código tem o endereço bloqueado.
 */
async function handle(request: Request) {
  if (request.headers.get("x-cg-guard") !== (await guardToken())) return new NextResponse("Not found", { status: 404 });
  const reason = request.headers.get("x-cg-motivo") ?? "";
  const kind = Object.hasOwn(KIND, reason) ? KIND[reason] : null;
  if (!kind) return refused();
  const page = (request.headers.get("x-cg-caminho") ?? "").slice(0, 120);
  const agent = (request.headers.get("signature-agent") || request.headers.get("user-agent") || "").replace(/["\s]+/g, " ").trim().slice(0, 90);
  try {
    const session = await getServerSession().catch(() => null);
    if (session?.user?.id) {
      if (!kind.account) return refused();
      await fetchBackend("/security/report", {
        method: "POST", userId: session.user.id, extraHeaders: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: kind.account, page, detail: agent }), cache: "no-store",
      });
    } else {
      const ip = (request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "desconhecido").split(",")[0].trim().slice(0, 60);
      // Caça ao código só conta a partir de vários pedidos do mesmo endereço em menos de um minuto.
      if (kind.visit === "source_probe_visit" && !sourceProbeHit(ip)) return refused();
      await fetchBackend("/security/visit", {
        method: "POST", userId: "site", extraHeaders: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: kind.visit, ip, page, detail: agent }), cache: "no-store",
      });
    }
  } catch {
    // O registro é o de menos: o pedido é recusado de qualquer jeito.
  }
  return refused();
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE, handle as HEAD, handle as OPTIONS };
