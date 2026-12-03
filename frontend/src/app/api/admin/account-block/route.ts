import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { requireUnlockedAdmin } from "@/server/admin-guard";

// O administrador bloqueia ou libera uma conta por atividade incomum (por exemplo, a que entrou por um endereço bloqueado).
const USER_ID = /^[A-Za-z0-9_-]{6,64}$/;

async function change(request: Request, method: "POST" | "DELETE") {
  const check = await requireUnlockedAdmin();
  if ("error" in check) return check.error;
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown };
  const userId = String(body.userId ?? "");
  if (!USER_ID.test(userId)) return NextResponse.json({ detail: "Conta inválida." }, { status: 400 });
  return createTextProxyResponse(await fetchBackend(`/security/block/${encodeURIComponent(userId)}`, { method, userId: check.userId, cache: "no-store" }));
}

export const POST = (request: Request) => change(request, "POST");
export const DELETE = (request: Request) => change(request, "DELETE");
