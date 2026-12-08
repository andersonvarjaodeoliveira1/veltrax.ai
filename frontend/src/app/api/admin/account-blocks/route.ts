import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { requireUnlockedAdmin } from "@/server/admin-guard";

// Contas avisadas ou bloqueadas por atitude suspeita: o administrador vê a lista para liberar quem chamar.
export async function GET() {
  const check = await requireUnlockedAdmin();
  if ("error" in check) return check.error;
  return createTextProxyResponse(await fetchBackend("/security/account-blocks", { method: "GET", userId: check.userId, cache: "no-store" }));
}
