import { NextResponse } from "next/server";

import { clientIp } from "@/lib/ip-block";
import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

export const dynamic = "force-dynamic";

const MAX_TEXT = 1500;
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/**
 * Feedback do membro (pedido do dono em 16/12): o popup do app e a página pública /feedback mandam para cá,
 * e o servidor guarda e envia por e-mail para o dono. Funciona com ou sem sessão.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ detail: "Não deu para ler o feedback. Tente de novo." }, { status: 400 });
  // Campo-isca que só robô preenche: responde como se tivesse dado certo e não envia nada.
  if (clip(body.site, 200).trim()) return NextResponse.json({ ok: true });

  const session = await getServerSession();
  const ip = clientIp(request.headers).slice(0, 64);
  const upstream = await fetchBackend("/member-feedback", {
    method: "POST",
    userId: session?.user?.id ?? "site",
    cache: "no-store",
    extraHeaders: { "Content-Type": "application/json" },
    body: JSON.stringify({
      improve: clip(body.improve, MAX_TEXT), problem: clip(body.problem, MAX_TEXT), email: clip(body.email, 255),
      source: body.source === "pagina" ? "pagina" : "popup", page: clip(body.page, 200), ip,
    }),
  });
  const data = (await upstream.json().catch(() => ({}))) as { detail?: unknown };
  if (!upstream.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "Não deu para enviar agora. Tente de novo em instantes.";
    return NextResponse.json({ detail }, { status: upstream.status === 429 || upstream.status === 400 ? upstream.status : 502 });
  }
  return NextResponse.json({ ok: true });
}
