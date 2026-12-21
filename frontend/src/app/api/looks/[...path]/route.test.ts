// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ value: null as { user: { id: string; is_admin?: boolean } } | null }));
const backend = vi.hoisted(() => vi.fn(async () => new Response(JSON.stringify({ products: [] }), { status: 200, headers: { "content-type": "application/json" } })));
vi.mock("@/server/session", () => ({ getServerSession: async () => session.value }));
vi.mock("@/server/backend-api", async (original) => ({ ...(await original<typeof import("@/server/backend-api")>()), fetchBackend: backend }));

import { DELETE, GET, POST, PUT } from "./route";

const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });
const req = (method: string, path: string, init: RequestInit = {}) => new Request(`https://clipgringa.gringatools.com/api/looks/${path}`, { method, ...init });
const sent = () => { const [path, init] = backend.mock.calls[0] as unknown as [string, { method: string; userId: string; body?: unknown; extraHeaders: Record<string, string> }]; return { path, ...init }; };

describe("repasse da tela Looks (teste)", () => {
  beforeEach(() => { backend.mockClear(); session.value = null; });

  it("sem sessão responde 401 sem chamar o servidor", async () => {
    expect((await GET(req("GET", "products"), ctx("products"))).status).toBe(401);
    expect(backend).not.toHaveBeenCalled();
  });

  it("membro: quem decide é o servidor, e a recusa dele chega como veio", async () => {
    session.value = { user: { id: "membro-1" } };
    backend.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Esta tela está em teste: por enquanto só o administrador usa." }), { status: 403, headers: { "content-type": "application/json" } }));
    const closed = await POST(req("POST", "runs", { headers: { "Content-Type": "application/json" }, body: "{}" }), ctx("runs"));
    expect(closed.status).toBe(403);
    expect((await closed.json()).detail).toContain("só o administrador");
    expect(sent()).toMatchObject({ path: "/looks/runs", method: "POST", userId: "membro-1" });
    backend.mockClear();
    expect((await GET(req("GET", "status"), ctx("status"))).status).toBe(200);
    expect(sent()).toMatchObject({ path: "/looks/status", userId: "membro-1" });
  });

  it("administrador: repassa leitura, JSON e apagar com o id da conta", async () => {
    session.value = { user: { id: "admin-1", is_admin: true } };
    expect((await GET(req("GET", "products"), ctx("products"))).status).toBe(200);
    expect(sent()).toMatchObject({ path: "/looks/products", method: "GET", userId: "admin-1" });
    backend.mockClear();
    await PUT(req("PUT", "products/abc", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Novo" }) }), ctx("products", "abc"));
    expect(sent()).toMatchObject({ path: "/looks/products/abc", method: "PUT", body: JSON.stringify({ name: "Novo" }), extraHeaders: { "Content-Type": "application/json" } });
    backend.mockClear();
    await DELETE(req("DELETE", "products/abc"), ctx("products", "abc"));
    expect(sent()).toMatchObject({ path: "/looks/products/abc", method: "DELETE" });
    expect(sent().body).toBeUndefined();
  });

  it("administrador: a foto vai como formulário, sem fixar o tipo do conteúdo", async () => {
    session.value = { user: { id: "admin-1", is_admin: true } };
    const form = new FormData();
    form.append("name", "Conjunto rosa");
    form.append("image", new File([new Uint8Array([1, 2, 3])], "foto.jpg", { type: "image/jpeg" }));
    await POST(req("POST", "products", { body: form }), ctx("products"));
    const call = sent();
    expect(call.body).toBeInstanceOf(FormData);
    expect((call.body as FormData).get("name")).toBe("Conjunto rosa");
    expect(call.extraHeaders).toEqual({});
  });
});
