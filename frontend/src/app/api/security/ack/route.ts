import { NextResponse } from "next/server";

import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

export const dynamic = "force-dynamic";

// A pessoa apertou "Entendido" no aviso de atitude suspeita: o servidor guarda, e o aviso para de voltar.
export async function POST() {
  const session = await getServerSession();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const upstream = await fetchBackend("/security/ack", { method: "POST", userId: session.user.id, cache: "no-store" });
  if (!upstream.ok) return NextResponse.json({ ok: false }, { status: 202 });
  const data = (await upstream.json().catch(() => ({}))) as { strikes?: number; blocked?: boolean; limit?: number; acknowledged?: boolean };
  return NextResponse.json({ ok: true, strikes: data.strikes ?? 0, blocked: Boolean(data.blocked), limit: data.limit ?? 2, acknowledged: Boolean(data.acknowledged) });
}
