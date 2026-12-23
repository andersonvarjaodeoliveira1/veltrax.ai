import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Webhook de saída: endereço que recebe um POST quando os cortes ficam prontos.
async function userId() {
  const session = await getServerSession();
  return session?.user?.id ?? null;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET() {
  const id = await userId();
  if (!id) return unauthorized();
  const upstream = await fetchBackend("/account/webhook", { method: "GET", userId: id, cache: "no-store" });
  return createTextProxyResponse(upstream);
}

export async function PUT(request: Request) {
  const id = await userId();
  if (!id) return unauthorized();
  const upstream = await fetchBackend("/account/webhook", {
    method: "PUT",
    userId: id,
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
  return createTextProxyResponse(upstream);
}

export async function POST() {
  const id = await userId();
  if (!id) return unauthorized();
  const upstream = await fetchBackend("/account/webhook/test", { method: "POST", userId: id });
  return createTextProxyResponse(upstream);
}
