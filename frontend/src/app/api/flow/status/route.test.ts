import { POST } from "./route";
import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

vi.mock("@/server/session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/server/backend-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/backend-api")>()),
  fetchBackend: vi.fn(),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("/api/flow/status", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  it("needs a signed-in member", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await POST(new Request("http://localhost/api/flow/status", { method: "POST", body: JSON.stringify({ connected: true }) }))).status).toBe(401);
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("forwards the reading with the Google account email read on the Flow screen", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ ok: true, active_id: "acc-a", switched: false }));
    const response = await POST(
      new Request("http://localhost/api/flow/status", {
        method: "POST",
        body: JSON.stringify({ connected: true, plan: "Ultra", credits: 0, account_email: " Conta.A@Exemplo.com " }),
      }),
    );
    expect(response.status).toBe(200);
    expect(fetchBackend).toHaveBeenCalledWith("/flow/status", {
      method: "POST",
      userId: "user-1",
      extraHeaders: { "Content-Type": "application/json" },
      body: JSON.stringify({ connected: true, plan: "Ultra", credits: 0, account_email: "conta.a@exemplo.com" }),
      cache: "no-store",
    });
  });

  it("sends a null email when the extension does not know it", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ ok: true, active_id: "acc-a", switched: false }));
    await POST(new Request("http://localhost/api/flow/status", { method: "POST", body: JSON.stringify({ connected: true, credits: 5 }) }));
    const call = vi.mocked(fetchBackend).mock.calls[0][1] as { body: string };
    expect(JSON.parse(call.body)).toMatchObject({ connected: true, credits: 5, account_email: null });
  });
});
