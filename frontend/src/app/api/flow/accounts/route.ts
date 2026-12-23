import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Contas do Flow e do Google do membro: lista e cadastro.
async function userId() {
  const session = await getServerSession();
  return session?.user?.id ?? null;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET() {
  const id = await userId();
  if (!id) return unauthorized();
  const upstream = await fetchBackend("/flow/accounts", { method: "GET", userId: id, cache: "no-store" });
  return createTextProxyResponse(upstream);
}

export async function POST(request: Request) {
  const id = await userId();
  if (!id) return unauthorized();
  const upstream = await fetchBackend("/flow/accounts", {
    method: "POST",
    userId: id,
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
  return createTextProxyResponse(upstream);
}
