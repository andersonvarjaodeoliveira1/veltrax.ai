import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/server/backend-api", () => ({
  fetchBackend: vi.fn(async () => new Response("{}", { status: 200 })),
  createProxyResponse: vi.fn((r: Response) => r),
}));

import { fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";
import { DELETE, GET, POST } from "./route";

const ctx = (...path: string[]) => ({ params: Promise.resolve({ path }) });

describe("Radar proxy", () => {
  beforeEach(() => vi.clearAllMocks());

  it("blocks people who are not signed in", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null as never);
    expect((await GET(new Request("http://x/api/radar/finds"), ctx("finds"))).status).toBe(401);
  });

  it("lets members read and keeps every change for the admin", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", is_admin: false } } as never);
    expect((await POST(new Request("http://x/api/radar/sweep", { method: "POST", body: "{}" }), ctx("sweep"))).status).toBe(403);
    expect((await DELETE(new Request("http://x/api/radar/niches/n1", { method: "DELETE" }), ctx("niches", "n1"))).status).toBe(403);
    expect(fetchBackend).not.toHaveBeenCalled();
    expect((await GET(new Request("http://x/api/radar/finds?niche=n1"), ctx("finds"))).status).toBe(200);
    expect(fetchBackend).toHaveBeenCalledWith("/radar/finds?niche=n1", expect.objectContaining({ method: "GET", userId: "u1" }));
  });

  it("forwards the admin's changes to the backend", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "admin-1", is_admin: true } } as never);
    expect((await POST(new Request("http://x/api/radar/audience", { method: "POST", body: "{}" }), ctx("audience"))).status).toBe(200);
    expect((await DELETE(new Request("http://x/api/radar/niches/n1", { method: "DELETE" }), ctx("niches", "n1"))).status).toBe(200);
    expect(fetchBackend).toHaveBeenLastCalledWith("/radar/niches/n1", expect.objectContaining({ method: "DELETE", userId: "admin-1" }));
  });
});
