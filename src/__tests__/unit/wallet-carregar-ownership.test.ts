// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  requireAnyOfPermissions: vi.fn(),
  userFindUnique: vi.fn(),
  aldeiaFindUnique: vi.fn(),
  eventoFindUnique: vi.fn(),
  pedidoCreate: vi.fn(),
  notificationCreate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requireAnyOfPermissions: mocks.requireAnyOfPermissions,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    aldeia: { findUnique: mocks.aldeiaFindUnique },
    evento: { findUnique: mocks.eventoFindUnique },
    pedidoCarregamento: { create: mocks.pedidoCreate },
    notificacao: { create: mocks.notificationCreate },
  },
}));

import { POST } from "@/app/api/wallet/carregar/route";

function request(body: unknown): import("next/server").NextRequest {
  return {
    json: async () => body,
    headers: new Headers(),
  } as unknown as import("next/server").NextRequest;
}

describe("POST /api/wallet/carregar — ownership do vendedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "user-1",
      nome: "Utilizador",
      email: "user@teste.invalid",
      telefone: "912345678",
      role: "user",
      aldeiaId: "aldeia-1",
      saldo: 0,
    });
    mocks.requireAnyOfPermissions.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-1",
      role: "vendedor",
      aldeiaId: "aldeia-1",
      deletedAt: null,
    });
    mocks.aldeiaFindUnique.mockResolvedValue({ metodosPagamentoAceites: null });
    mocks.eventoFindUnique.mockResolvedValue({ aldeiaId: "aldeia-1" });
    mocks.pedidoCreate.mockResolvedValue({
      id: "pedido-1",
      valor: 50,
      estado: "pendente",
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
      vendedor: { id: "seller-1", nome: "Vendedor", telefone: "911111111" },
      user: { id: "user-1", nome: "Utilizador" },
    });
    mocks.notificationCreate.mockResolvedValue({});
  });

  it("rejeita vendedor que pertence a outra aldeia sem criar pedido", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-2",
      role: "vendedor",
      aldeiaId: "aldeia-2",
      deletedAt: null,
    });

    const response = await POST(request({
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-2",
      aldeiaId: "aldeia-1",
    }));

    expect(response.status).toBe(403);
    expect(mocks.pedidoCreate).not.toHaveBeenCalled();
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
  });

  it("rejeita utilizador eliminado ou que já não tem papel de vendedor", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "seller-1",
      role: "user",
      aldeiaId: "aldeia-1",
      deletedAt: null,
    });

    const response = await POST(request({
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
    }));

    expect(response.status).toBe(404);
    expect(mocks.pedidoCreate).not.toHaveBeenCalled();
  });

  it("cria pedido quando o vendedor activo pertence à aldeia do pedido", async () => {
    const response = await POST(request({
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(mocks.pedidoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: "user-1",
        vendedorId: "seller-1",
        aldeiaId: "aldeia-1",
        valor: 50,
      }),
    }));
  });
});
