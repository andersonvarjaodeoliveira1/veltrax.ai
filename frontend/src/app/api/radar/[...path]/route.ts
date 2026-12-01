import { NextResponse } from "next/server";

import { createProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Radar de formatos. Qualquer conta com sessão lê; quem pode ver os achados e quem muda nichos é decidido no servidor.
// Mudanças (atualizar, nichos, público) só passam daqui para o administrador.
async function proxy(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { path } = await params;
  if (request.method !== "GET" && !(session.user as { is_admin?: boolean }).is_admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const isBody = request.method === "POST";
  const contentType = request.headers.get("content-type") || "";
  const body: BodyInit | undefined = isBody ? await request.text() : undefined;
  const upstream = await fetchBackend(`/radar/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, {
    method: request.method,
    signal: request.signal,
    userId: session.user.id,
    extraHeaders: typeof body === "string" && contentType ? { "Content-Type": contentType } : {},
    body,
    cache: "no-store",
  });
  return createProxyResponse(upstream);
}

export const GET = proxy;
export const POST = proxy;
export const DELETE = proxy;
