import { POST } from "./route";
import { verifyPassword } from "better-auth/crypto";
import prisma from "@/lib/prisma";
import { recordAccountIp } from "@/server/member-access";
import { getServerSession } from "@/server/session";

vi.mock("better-auth/crypto", () => ({ verifyPassword: vi.fn().mockResolvedValue(true) }));

vi.mock("@/lib/prisma", () => ({
  default: { account: { findFirst: vi.fn().mockResolvedValue({ password: "hash" }) } },
}));

vi.mock("@/server/admin-lock", () => ({
  ADMIN_COOKIE: "cg-admin",
  ADMIN_UNLOCK_SECONDS: 1800,
  isAdminUnlocked: vi.fn(),
  signUnlock: vi.fn().mockReturnValue("assinado"),
}));

vi.mock("@/server/announcements", () => ({ requireAnnouncementAdmin: vi.fn().mockResolvedValue(null) }));
vi.mock("@/server/member-access", () => ({ recordAccountIp: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/server/session", () => ({
  getServerSession: vi.fn().mockResolvedValue({ user: { id: "admin-1", is_admin: true } }),
}));

const unlock = (password: string, ip = "45.33.32.156, 172.20.0.3") =>
  POST(
    new Request("https://clipgringa.test/api/admin/unlock", {
      method: "POST",
      headers: { "x-forwarded-for": ip },
      body: JSON.stringify({ password }),
    }),
  );

describe("/api/admin/unlock", () => {
  beforeEach(() => vi.clearAllMocks());

  it("destrava o Admin e liga o endereço de casa à conta", async () => {
    const response = await unlock("senha-certa");

    expect(response.status).toBe(200);
    expect(response.cookies.get("cg-admin")?.value).toBe("assinado");
    expect(recordAccountIp).toHaveBeenCalledWith("admin-1", "45.33.32.156, 172.20.0.3");
  });

  it("senha errada não destrava nem grava o endereço", async () => {
    vi.mocked(verifyPassword).mockResolvedValueOnce(false);

    const response = await unlock("errada");

    expect(response.status).toBe(401);
    expect(recordAccountIp).not.toHaveBeenCalled();
  });

  it("sem sessão de administrador nem tenta a senha", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);

    const response = await unlock("senha-certa");

    expect(response.status).toBe(401);
    expect(prisma.account.findFirst).not.toHaveBeenCalled();
    expect(recordAccountIp).not.toHaveBeenCalled();
  });
});
