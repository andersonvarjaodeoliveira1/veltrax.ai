import { NextResponse } from "next/server";

import { createProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Looks com IA (teste): vitrine de produtos, envios ao Flow e galeria. Enquanto estiver em teste só o administrador passa
// daqui; o servidor confere de novo. Aceita envio de foto (multipart) e devolve a foto do produto como arquivo.
async function proxy(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const session = await getServerSession();
  if (!session?.user?.id) return NextResponse.json({ detail: "Entre na sua conta para continuar." }, { status: 401 });
  if (!(session.user as { is_admin?: boolean }).is_admin) {
    return NextResponse.json({ detail: "Esta tela está em teste: por enquanto só o administrador usa." }, { status: 403 });
  }
  const { path } = await params;
  const hasBody = request.method === "POST" || request.method === "PUT";
  const contentType = request.headers.get("content-type") || "";
  let body: BodyInit | undefined;
  if (hasBody) {
    try {
      body = contentType.includes("multipart/form-data") ? await request.formData() : await request.text();
    } catch {
      return NextResponse.json({ detail: "O envio chegou incompleto. Confira a internet e tente de novo." }, { status: 400 });
    }
  }
  const upstream = await fetchBackend(`/looks/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, {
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
export const PUT = proxy;
export const DELETE = proxy;
