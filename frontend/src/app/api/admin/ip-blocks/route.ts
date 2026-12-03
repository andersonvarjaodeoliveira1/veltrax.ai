import { clientIp } from "@/lib/ip-block";
import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { requireUnlockedAdmin } from "@/server/admin-guard";

// Endereços de internet bloqueados pela proteção contra robôs: o administrador vê, bloqueia na mão e libera.
export async function GET() {
  const check = await requireUnlockedAdmin();
  if ("error" in check) return check.error;
  return createTextProxyResponse(await fetchBackend("/security/ip-blocks", { method: "GET", userId: check.userId, cache: "no-store" }));
}

export async function POST(request: Request) {
  const check = await requireUnlockedAdmin();
  if ("error" in check) return check.error;
  const body = (await request.json().catch(() => ({}))) as { ip?: unknown; note?: unknown };
  return createTextProxyResponse(await fetchBackend("/security/ip-blocks", {
    method: "POST", userId: check.userId, cache: "no-store",
    // O servidor recusa bloquear o endereço de quem está pedindo (o administrador ficaria de fora).
    extraHeaders: { "Content-Type": "application/json", "x-cg-ip": clientIp(request.headers) },
    body: JSON.stringify({ ip: String(body.ip ?? "").slice(0, 60), note: String(body.note ?? "").slice(0, 120) }),
  }));
}

export async function DELETE(request: Request) {
  const check = await requireUnlockedAdmin();
  if ("error" in check) return check.error;
  const ip = new URL(request.url).searchParams.get("ip") ?? "";
  return createTextProxyResponse(await fetchBackend(`/security/ip-blocks/${encodeURIComponent(ip)}`, { method: "DELETE", userId: check.userId, cache: "no-store" }));
}
