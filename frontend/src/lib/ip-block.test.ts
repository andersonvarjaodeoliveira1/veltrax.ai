import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { adminWhatsAppUrl, blockedIpPage, blockedIps, clientIp, resetBlockedIps } from "./ip-block";
import { middleware } from "../middleware";

const BOT = "45.33.32.156";
const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const headersOf = (value: Record<string, string>) => ({ get: (name: string) => value[name] ?? null });

function backend(ips: string[], status = 200) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(JSON.stringify({ ips }), { status });
  }));
  return calls;
}

beforeEach(() => { resetBlockedIps(); vi.stubEnv("BACKEND_AUTH_SECRET", "segredo-de-teste"); vi.stubEnv("BACKEND_INTERNAL_URL", "http://servidor:8000/"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("endereço de quem pediu", () => {
  it("pega o primeiro da lista e ignora o que não é endereço", () => {
    expect(clientIp(headersOf({ "x-forwarded-for": `${BOT}, 172.20.0.3` }))).toBe(BOT);
    expect(clientIp(headersOf({ "x-real-ip": "2606:4700:4700::1111" }))).toBe("2606:4700:4700::1111");
    expect(clientIp(headersOf({ "x-forwarded-for": "::ffff:45.33.32.156" }))).toBe(BOT);
    expect(clientIp(headersOf({ "x-forwarded-for": "<script>alert(1)</script>" }))).toBe("");
    expect(clientIp(headersOf({}))).toBe("");
  });
});

describe("tela do endereço bloqueado", () => {
  it("pede para falar com o administrador pelo WhatsApp e mostra o endereço", () => {
    const page = blockedIpPage(BOT);
    expect(page).toContain("Acesso bloqueado");
    expect(page).toContain("fale com o administrador pelo WhatsApp");
    expect(page).toContain(`<strong>${BOT}</strong>`);
    expect(page).toContain("https://wa.me/5511913142143?text=");
    expect(decodeURIComponent(adminWhatsAppUrl(BOT))).toContain(`Meu endereço é ${BOT}`);
  });
  it("não repete na tela um texto que não seja endereço", () => {
    expect(blockedIpPage('"><script>x</script>')).not.toContain("<script>");
  });
});

describe("lista de endereços bloqueados", () => {
  it("vem do servidor com pedido assinado e fica guardada por alguns segundos", async () => {
    const calls = backend([BOT]);
    expect((await blockedIps(1_000_000)).has(BOT)).toBe(true);
    expect((await blockedIps(1_010_000)).has(BOT)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://servidor:8000/security/blocked-ips");
    expect(calls[0].headers["x-clipgringa-user-id"]).toBe("site");
    expect(calls[0].headers["x-clipgringa-signature"]).toMatch(/^[0-9a-f]{64}$/);
    await blockedIps(1_031_000);
    expect(calls).toHaveLength(2);
  });
  it("com o servidor fora do ar, vale a última lista e tenta de novo logo", async () => {
    backend([BOT]);
    await blockedIps(1_000_000);
    const failing = backend([], 500);
    expect((await blockedIps(1_031_000)).has(BOT)).toBe(true);
    expect((await blockedIps(1_033_000)).has(BOT)).toBe(true);
    expect(failing).toHaveLength(1);
    await blockedIps(1_037_000);
    expect(failing).toHaveLength(2);
  });
});

describe("middleware · endereço bloqueado", () => {
  const visit = (path: string, ip: string | null, init: { method?: string } = {}) => middleware(new NextRequest(`https://clipgringa.gringatools.com${path}`, {
    method: init.method ?? "GET", headers: { "user-agent": chrome, ...(ip ? { "x-forwarded-for": ip } : {}) },
  }));

  it("mostra só o aviso em qualquer tela e recusa a API", async () => {
    backend([BOT]);
    const page = await visit("/sign-in", BOT);
    expect(page.status).toBe(403);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("Falar com o administrador");
    const api = await visit("/api/tasks/", BOT);
    expect(api.status).toBe(403);
    expect(await api.json()).toMatchObject({ code: "ip_blocked" });
    expect((await visit("/sign-in", BOT, { method: "POST" })).headers.get("content-type")).toContain("application/json");
  });

  it("deixa abertos os textos legais e os avisos de pagamento", async () => {
    backend([BOT]);
    for (const path of ["/privacy", "/terms", "/data-deletion", "/robots.txt", "/api/billing/webhook", "/api/billing/revenuecat-webhook"]) {
      expect((await visit(path, BOT)).status, path).toBe(200);
    }
    expect((await visit("/api/billing/checkout", BOT)).status).toBe(403);
  });

  it("não atrapalha os outros endereços nem consulta o servidor quando não sabe o endereço", async () => {
    const calls = backend([BOT]);
    expect((await visit("/sign-in", null)).status).toBe(200);
    expect(calls).toHaveLength(0);
    expect((await visit("/sign-in", "45.33.32.157")).status).toBe(200);
  });

  it("continua registrando a isca de quem já está bloqueado, para renovar o prazo", async () => {
    backend([BOT]);
    const response = await visit("/api/interno/mapa-do-sistema.json", BOT);
    expect(response.headers.get("x-middleware-rewrite")).toContain("/api/security/agente");
  });
});
