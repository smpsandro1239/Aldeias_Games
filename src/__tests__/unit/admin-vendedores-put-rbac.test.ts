// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getFullUserFromRequest: mocks.getFullUserFromRequest }));
vi.mock("@/lib/rbac/checkPermission", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    $transaction: mocks.transaction,
  },
}));

import { PUT } from "@/app/api/admin/vendedores/route";

function request(body: unknown): import("next/server").NextRequest {
  return {
    json: async () => body,
    headers: new Headers(),
  } as unknown as import("next/server").NextRequest;
}

describe("PUT /api/admin/vendedores — autorização e auditoria", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1", role: "aldeia_admin", aldeiaId: "aldeia-1",
    });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-1", role: "vendedor", aldeiaId: "aldeia-1",
    });
    mocks.userUpdate.mockResolvedValue({
      id: "seller-1", nome: "Vendedor", role: "vendedor",
      comissaoPercentual: 10, comissaoAtiva: true,
    });
    mocks.auditCreate.mockResolvedValue({});
    const tx = {
      user: { update: mocks.userUpdate },
      auditLog: { create: mocks.auditCreate },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it("nega utilizador comum antes de consultar ou alterar o alvo", async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "user-1", role: "user", aldeiaId: "aldeia-1",
    });
    const response = await PUT(request({ userId: "seller-1", comissaoAtiva: true }));
    expect(response.status).toBe(403);
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("nega administrador sem permissão efectiva", async () => {
    mocks.requirePermission.mockResolvedValue(new Response("forbidden", { status: 403 }));
    const response = await PUT(request({ userId: "seller-1", comissaoAtiva: true }));
    expect(response.status).toBe(403);
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin-1", "MANAGE_ALDEIA", "aldeia-1");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("nega alvo de outra aldeia", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-2", role: "vendedor", aldeiaId: "aldeia-2",
    });
    const response = await PUT(request({ userId: "seller-2", comissaoAtiva: true }));
    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("impede administrador de aldeia de promover utilizador a administrador", async () => {
    const response = await PUT(request({ userId: "seller-1", role: "aldeia_admin" }));
    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("actualiza comissão e grava auditoria na mesma transacção", async () => {
    const response = await PUT(request({
      userId: "seller-1", comissaoPercentual: 10, comissaoAtiva: true,
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "seller-1" },
      data: { comissaoPercentual: 10, comissaoAtiva: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "admin-1",
        aldeiaId: "aldeia-1",
        action: "ADMIN_UPDATE_VENDOR_SETTINGS",
        resourceId: "seller-1",
      }),
    });
  });

  it("rejeita percentagem superior a 50%", async () => {
    const response = await PUT(request({ userId: "seller-1", comissaoPercentual: 51 }));
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
