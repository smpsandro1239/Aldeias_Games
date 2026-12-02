import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdateMany: vi.fn(),
  refreshTokenUpdateMany: vi.fn(),
  transaction: vi.fn(),
  getFullUserFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  logCRUD: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/lib/audit", () => ({
  logCRUD: mocks.logCRUD,
}));

import { DELETE } from "@/app/api/users/[id]/route";

describe("DELETE /api/users/[id] — preservação do ledger financeiro", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
    });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-1",
      nome: "Vendedor Histórico",
      email: "seller@example.test",
      role: "vendedor",
      aldeiaId: "aldeia-1",
      deletedAt: null,
    });
    mocks.userUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    mocks.refreshTokenUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        user: { updateMany: mocks.userUpdateMany },
        refreshToken: { updateMany: mocks.refreshTokenUpdateMany },
      }),
    );
    mocks.logCRUD.mockResolvedValue(undefined);
  });

  it("desactiva a conta e revoga sessões sem apagar caixa, vendas ou movimentos", async () => {
    const response = await DELETE(
      new NextRequest("http://localhost/api/users/seller-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "seller-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      message: "Utilizador desactivado. O histórico financeiro foi preservado.",
    });

    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { id: "seller-1", deletedAt: null },
      data: {
        deletedAt: expect.any(Date),
        deletedReason: "Desactivado por administrador",
      },
    });
    expect(mocks.refreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: "seller-1", revoked: false },
      data: { revoked: true },
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.logCRUD).toHaveBeenCalledWith(
      "admin-1",
      "delete",
      "user",
      "seller-1",
      expect.objectContaining({ nome: "Vendedor Histórico" }),
      expect.any(String),
      expect.any(String),
    );
  });

  it("não permite desactivar uma conta que já foi desactivada", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-1",
      nome: "Vendedor Histórico",
      email: "seller@example.test",
      role: "vendedor",
      aldeiaId: "aldeia-1",
      deletedAt: new Date(),
    });

    const response = await DELETE(
      new NextRequest("http://localhost/api/users/seller-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "seller-1" }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
