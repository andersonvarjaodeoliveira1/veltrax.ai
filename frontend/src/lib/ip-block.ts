// Bloqueio por endereço de internet (IP): quem chegou sem conta e pediu um arquivo-isca dos robôs fica recusado no
// site inteiro, com o aviso para falar com o administrador. A lista mora no servidor (`blocked_ips`); o middleware
// guarda uma cópia por alguns segundos para não consultar o servidor a cada pedido.
// Este arquivo roda no middleware: nada de módulos do Node aqui.

export const ADMIN_WHATSAPP = "5511913142143";
export const BLOCKED_IP_MESSAGE = "Acesso bloqueado pela proteção contra robôs do ClipGringa. Fale com o administrador no WhatsApp (11) 91314-2143 para liberar.";

const IP_SHAPE = /^[0-9a-f:.]{3,45}$/i;

/** O endereço de quem pediu, como o Caddy repassa. Vazio quando não dá para saber. */
export function clientIp(headers: { get(name: string): string | null }): string {
  const raw = (headers.get("x-forwarded-for") || headers.get("x-real-ip") || "").split(",")[0].trim().toLowerCase();
  const ip = raw.startsWith("::ffff:") && raw.includes(".") ? raw.slice(7) : raw;
  return IP_SHAPE.test(ip) ? ip : "";
}

export function adminWhatsAppUrl(ip: string): string {
  const text = `Olá Anderson! Meu acesso ao ClipGringa foi bloqueado pela proteção contra robôs. Meu endereço é ${ip}. Preciso de ajuda para liberar.`;
  return `https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

/** A tela que o endereço bloqueado vê no lugar de qualquer página. */
export function blockedIpPage(ip: string): string {
  const safe = IP_SHAPE.test(ip) ? ip : "";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noai">
<title>Acesso bloqueado, ClipGringa</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#141415;color:#EDEDED;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:460px}
h1{margin:0 0 12px;font-size:24px;line-height:32px;font-weight:500;letter-spacing:-.01em}
p{margin:0 0 12px;color:#A1A1A6}
strong{color:#EDEDED;font-weight:500;font-variant-numeric:tabular-nums}
a{display:inline-flex;align-items:center;min-height:44px;margin-top:12px;padding:0 20px;border-radius:6px;background:#7B3FE4;color:#fff;font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid #EDEDED;outline-offset:2px}
@media (prefers-color-scheme:light){body{background:#FAFAFA;color:#171717}p{color:#525252}strong{color:#171717}a:focus-visible{outline-color:#171717}}
</style>
</head>
<body>
<main>
<h1>Acesso bloqueado</h1>
<p>A proteção contra robôs do ClipGringa bloqueou este endereço de internet${safe ? ` (<strong>${safe}</strong>)` : ""}.</p>
<p>Se você é assinante e isso foi um engano, fale com o administrador pelo WhatsApp <strong>(11) 91314-2143</strong> para liberar o acesso.</p>
<a href="${adminWhatsAppUrl(safe || "desconhecido")}" rel="noopener noreferrer">Falar com o administrador</a>
</main>
</body>
</html>`;
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Mesma assinatura de `buildBackendAuthHeaders`, feita com a Web Crypto (o middleware não tem o módulo crypto do Node). */
async function siteHeaders(): Promise<Record<string, string>> {
  const secret = process.env.BACKEND_AUTH_SECRET?.trim();
  if (!secret) return { "x-clipgringa-user-id": "site" };
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`site:${timestamp}`)));
  return { "x-clipgringa-user-id": "site", "x-clipgringa-ts": timestamp, "x-clipgringa-signature": signature };
}

const RETRY_MS = 5_000;
let cache: { at: number; ips: Set<string> } = { at: 0, ips: new Set() };
let loading: Promise<void> | null = null;

function ttlMs(): number {
  const seconds = Number(process.env.IP_BLOCK_CACHE_SECONDS);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1000;
}

async function load(now: number): Promise<void> {
  try {
    const base = (process.env.BACKEND_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");
    const response = await fetch(`${base}/security/blocked-ips`, { headers: await siteHeaders(), cache: "no-store", signal: AbortSignal.timeout(1500) });
    if (!response.ok) throw new Error(String(response.status));
    const data = (await response.json()) as { ips?: unknown };
    cache = { at: now, ips: new Set(Array.isArray(data.ips) ? data.ips.filter((ip): ip is string => typeof ip === "string") : []) };
  } catch {
    // Servidor fora do ar: vale a última lista conhecida, e tenta de novo em poucos segundos.
    cache = { at: now - ttlMs() + RETRY_MS, ips: cache.ips };
  }
}

/** Os endereços bloqueados agora (cópia de até IP_BLOCK_CACHE_SECONDS, 30 por padrão). */
export async function blockedIps(now = Date.now()): Promise<Set<string>> {
  if (now - cache.at >= ttlMs()) {
    loading ??= load(now).finally(() => { loading = null; });
    await loading;
  }
  return cache.ips;
}

/** Só para os testes: esquece a cópia. */
export function resetBlockedIps(): void {
  cache = { at: 0, ips: new Set() };
  loading = null;
}
