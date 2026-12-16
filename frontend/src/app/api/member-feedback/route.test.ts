import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ value: null as { user: { id: string } } | null }));
const backend = vi.hoisted(() => vi.fn(async () => new Response(JSON.stringify({ ok: true, emailed: true }), { status: 200 })));
vi.mock("@/server/session", () => ({ getServerSession: async () => session.value }));
vi.mock("@/server/backend-api", () => ({ fetchBackend: backend }));

import { POST } from "./route";

const call = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("https://clipgringa.gringatools.com/api/member-feedback", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const sent = () => { const [path, init] = backend.mock.calls[0] as unknown as [string, { userId: string; body: string }]; return { path, userId: init.userId, body: JSON.parse(init.body) }; };

describe("feedback do membro", () => {
  beforeEach(() => { backend.mockClear(); session.value = null; });

  it("com sessão manda o id da conta; o servidor é quem sabe o e-mail", async () => {
    session.value = { user: { id: "membro-1" } };
    const response = await call({ improve: "Escolher o tamanho", problem: "", source: "popup", page: "/tasks/1" }, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(sent()).toEqual({ path: "/member-feedback", userId: "membro-1", body: { improve: "Escolher o tamanho", problem: "", email: "", source: "popup", page: "/tasks/1", ip: "203.0.113.9" } });
  });

  it("sem sessão (página do e-mail) vai como visitante, com o e-mail digitado", async () => {
    await call({ problem: "Não consegui entrar", email: "ana@exemplo.com", source: "pagina", page: "/feedback" });
    expect(sent().userId).toBe("site");
    expect(sent().body).toMatchObject({ email: "ana@exemplo.com", source: "pagina" });
  });

  it("campo-isca preenchido: responde que deu certo e não envia nada", async () => {
    const response = await call({ problem: "compre agora", site: "http://spam.example" });
    expect(response.status).toBe(200);
    expect(backend).not.toHaveBeenCalled();
  });

  it("corta texto grande demais e ignora origem desconhecida", async () => {
    await call({ improve: "x".repeat(3000), source: "outra" });
    expect(sent().body.improve).toHaveLength(1500);
    expect(sent().body.source).toBe("popup");
  });

  it("repassa a recusa do servidor em português e esconde erro interno", async () => {
    backend.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Você já enviou vários feedbacks agora há pouco. Tente de novo mais tarde." }), { status: 429 }));
    const limited = await call({ improve: "a" });
    expect(limited.status).toBe(429);
    expect((await limited.json()).detail).toContain("mais tarde");
    backend.mockResolvedValueOnce(new Response("Internal Server Error", { status: 500 }));
    const broken = await call({ improve: "a" });
    expect(broken.status).toBe(502);
    expect((await broken.json()).detail).toBe("Não deu para enviar agora. Tente de novo em instantes.");
  });

  it("corpo que não é JSON é recusado", async () => {
    const response = await call("isto não é json");
    expect(response.status).toBe(400);
    expect(backend).not.toHaveBeenCalled();
  });
});
