import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// Porta de entrada do BFF para as rotas novas de relatório, indicação e agência.
// Só passa o que está na lista: o resto do backend continua fechado por aqui.
const ALLOWED = [
  /^account\/monthly-report$/,
  /^referrals$/,
  /^referrals\/complete$/,
  /^agency$/,
  /^agency\/overview$/,
  /^agency\/links$/,
  /^agency\/links\/[a-f0-9]{1,40}$/,
];

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { path } = await params;
  const route = path.join("/");
  if (!ALLOWED.some((allowed) => allowed.test(route))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const search = new URL(request.url).search;
  const method = request.method;
  const body = method === "POST" || method === "PATCH" ? await request.text() : undefined;
  const upstream = await fetchBackend(`/${route}${search}`, {
    method,
    userId: session.user.id,
    headers: body ? { "content-type": "application/json" } : undefined,
    body,
    cache: "no-store",
  });
  return createTextProxyResponse(upstream);
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST };
