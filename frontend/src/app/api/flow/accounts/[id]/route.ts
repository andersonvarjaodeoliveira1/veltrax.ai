import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Escolher (PATCH active=true) ou remover (DELETE) uma conta do Flow do membro.
type Context = { params: Promise<{ id: string }> };

async function userId() {
  const session = await getServerSession();
  return session?.user?.id ?? null;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function PATCH(request: Request, { params }: Context) {
  const id = await userId();
  if (!id) return unauthorized();
  const { id: accountId } = await params;
  const upstream = await fetchBackend(`/flow/accounts/${encodeURIComponent(accountId)}`, {
    method: "PATCH",
    userId: id,
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
  return createTextProxyResponse(upstream);
}

export async function DELETE(_request: Request, { params }: Context) {
  const id = await userId();
  if (!id) return unauthorized();
  const { id: accountId } = await params;
  const upstream = await fetchBackend(`/flow/accounts/${encodeURIComponent(accountId)}`, {
    method: "DELETE",
    userId: id,
  });
  return createTextProxyResponse(upstream);
}
