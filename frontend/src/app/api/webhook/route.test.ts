import { GET, POST, PUT } from "./route";
import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

vi.mock("@/server/session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/server/backend-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/backend-api")>()),
  fetchBackend: vi.fn(),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("/api/webhook", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  it("needs a signed-in member", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await PUT(new Request("http://localhost/api/webhook", { method: "PUT", body: "{}" }))).status).toBe(401);
    expect((await POST()).status).toBe(401);
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("reads the saved URL as the signed-in member", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ url: "https://hook.example/abc" }));
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: "https://hook.example/abc" });
    expect(fetchBackend).toHaveBeenCalledWith("/account/webhook", { method: "GET", userId: "user-1", cache: "no-store" });
  });

  it("saves the URL and forwards the backend refusal", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ url: "https://hook.example/abc" }));
    await PUT(new Request("http://localhost/api/webhook", { method: "PUT", body: JSON.stringify({ url: "https://hook.example/abc" }) }));
    expect(fetchBackend).toHaveBeenCalledWith("/account/webhook", {
      method: "PUT",
      userId: "user-1",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://hook.example/abc" }),
    });

    vi.mocked(fetchBackend).mockResolvedValue(json({ detail: "Informe um endereço http(s) completo" }, 400));
    const refused = await PUT(new Request("http://localhost/api/webhook", { method: "PUT", body: JSON.stringify({ url: "x" }) }));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ detail: "Informe um endereço http(s) completo" });
  });

  it("sends the test to the backend test route", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ ok: true }));
    const response = await POST();
    expect(response.status).toBe(200);
    expect(fetchBackend).toHaveBeenCalledWith("/account/webhook/test", { method: "POST", userId: "user-1" });
  });
});
