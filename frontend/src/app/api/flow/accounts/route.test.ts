import { GET, POST } from "./route";
import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

vi.mock("@/server/session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/server/backend-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/backend-api")>()),
  fetchBackend: vi.fn(),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("/api/flow/accounts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "user-1" } } as never);
  });

  it("needs a signed-in member", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await POST(new Request("http://localhost/api/flow/accounts", { method: "POST", body: "{}" }))).status).toBe(401);
    expect(fetchBackend).not.toHaveBeenCalled();
  });

  it("lists the member's Flow accounts", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ accounts: [], active_id: null, needs_switch: false }));
    const response = await GET();
    expect(response.status).toBe(200);
    expect(fetchBackend).toHaveBeenCalledWith("/flow/accounts", { method: "GET", userId: "user-1", cache: "no-store" });
  });

  it("adds an account with the payload", async () => {
    vi.mocked(fetchBackend).mockResolvedValue(json({ id: "acc-1", label: "Trabalho", email: "", active: true }));
    const response = await POST(
      new Request("http://localhost/api/flow/accounts", { method: "POST", body: JSON.stringify({ label: "Trabalho", email: "" }) }),
    );
    expect(response.status).toBe(200);
    expect(fetchBackend).toHaveBeenCalledWith("/flow/accounts", {
      method: "POST",
      userId: "user-1",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "Trabalho", email: "" }),
    });
  });
});
