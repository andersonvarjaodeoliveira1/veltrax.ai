import { beforeEach, describe, expect, it, vi } from "vitest";

const executeRaw = vi.fn<(...args: unknown[]) => Promise<number>>(async () => 1);
vi.mock("@/lib/prisma", () => ({ default: { $executeRaw: (...args: unknown[]) => executeRaw(...args), $queryRaw: vi.fn(async () => []) } }));
vi.mock("@/server/backend-api", () => ({ fetchBackend: vi.fn() }));

import { recordAccountIp } from "./member-access";

describe("endereço de onde a conta entrou", () => {
  beforeEach(() => executeRaw.mockClear());

  it("grava o primeiro endereço da lista, sem o prefixo de IPv4 dentro de IPv6", async () => {
    await recordAccountIp("user-1", "::ffff:45.33.32.156, 172.20.0.3");
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const [, userId, ip] = executeRaw.mock.calls[0];
    expect([userId, ip]).toEqual(["user-1", "45.33.32.156"]);
  });

  it("não grava nada sem endereço, com texto que não é endereço ou sem conta", async () => {
    await recordAccountIp("user-1", null);
    await recordAccountIp("user-1", "desconhecido!");
    await recordAccountIp("", "45.33.32.156");
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("falha no banco não impede a entrada", async () => {
    executeRaw.mockRejectedValueOnce(new Error("sem tabela"));
    await expect(recordAccountIp("user-1", "45.33.32.156")).resolves.toBeUndefined();
  });
});
