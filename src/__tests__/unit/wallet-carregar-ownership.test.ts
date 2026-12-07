// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  requireAnyOfPermissions: vi.fn(),
  userFindUnique: vi.fn(),
  aldeiaFindUnique: vi.fn(),
  eventoFindUnique: vi.fn(),
  pedidoCreate: vi.fn(),
  pedidoFindFirst: vi.fn(),
  pedidoUpdateMany: vi.fn(),
  pedidoUpdate: vi.fn(),
  transaction: vi.fn(),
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
    pedidoCarregamento: {
      create: mocks.pedidoCreate,
      findFirst: mocks.pedidoFindFirst,
      updateMany: mocks.pedidoUpdateMany,
      update: mocks.pedidoUpdate,
    },
    notificacao: { create: mocks.notificationCreate },
    $transaction: mocks.transaction,
  },
}));

import { POST } from "@/app/api/wallet/carregar/route";

function request(body: unknown, key = "request-key-0001"): import("next/server").NextRequest {
  return {
    json: async () => body,
    headers: new Headers({ "Idempotency-Key": key }),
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
      saldoCents: 0,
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
      valorCents: 5000,
      estado: "pendente",
      notificadoVendedor: false,
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
      vendedor: { id: "seller-1", nome: "Vendedor", telefone: "911111111" },
      user: { id: "user-1", nome: "Utilizador" },
    });
    mocks.pedidoFindFirst.mockResolvedValue(null);
    mocks.pedidoUpdateMany.mockResolvedValue({ count: 1 });
    mocks.pedidoUpdate.mockResolvedValue({});
    mocks.notificationCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        pedidoCarregamento: {
          create: mocks.pedidoCreate,
          updateMany: mocks.pedidoUpdateMany,
          update: mocks.pedidoUpdate,
        },
        notificacao: { create: mocks.notificationCreate },
      }),
    );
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

  it("exige uma chave de idempotência para pedidos associados a vendedor", async () => {
    const response = await POST(request({
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
    }, ""));

    expect(response.status).toBe(400);
    expect(mocks.pedidoCreate).not.toHaveBeenCalled();
  });

  it("recupera a operação concorrente após conflito da restrição única", async () => {
    const body = {
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
    };
    const requestHash = createHash("sha256").update(JSON.stringify({
      userId: "user-1",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
      valorCents: 5000,
      metodoCarregamento: "vendedor",
      eventoId: null,
    })).digest("hex");
    const existing = {
      id: "pedido-concorrente",
      valorCents: 5000,
      estado: "pendente",
      notificadoVendedor: true,
      requestHash,
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
      vendedor: { id: "seller-1", nome: "Vendedor", telefone: "911111111" },
      user: { id: "user-1", nome: "Utilizador" },
    };
    mocks.pedidoFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    mocks.pedidoCreate.mockRejectedValueOnce({ code: "P2002" });

    const response = await POST(request(body));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.duplicate).toBe(true);
    expect(result.data.id).toBe("pedido-concorrente");
  });

  it("reutiliza o pedido existente quando a mesma chave é repetida", async () => {
    const body = {
      valor: 50,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
    };
    const first = await POST(request(body));
    expect(first.status).toBe(201);

    const createdData = mocks.pedidoCreate.mock.calls[0][0].data;
    mocks.pedidoFindFirst.mockResolvedValue({
      id: "pedido-1",
      valorCents: 5000,
      estado: "pendente",
      notificadoVendedor: true,
      requestHash: createdData.requestHash,
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
      vendedor: { id: "seller-1", nome: "Vendedor", telefone: "911111111" },
      user: { id: "user-1", nome: "Utilizador" },
    });

    const second = await POST(request(body));
    const result = await second.json();

    expect(second.status).toBe(200);
    expect(result.duplicate).toBe(true);
    expect(result.data.id).toBe("pedido-1");
    expect(mocks.pedidoCreate).toHaveBeenCalledTimes(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
  });

  it("rejeita reutilização da chave com valor diferente", async () => {
    mocks.pedidoFindFirst.mockResolvedValue({
      id: "pedido-1",
      valor: 50,
      estado: "pendente",
      notificadoVendedor: true,
      requestHash: "a".repeat(64),
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
      vendedor: { id: "seller-1", nome: "Vendedor", telefone: "911111111" },
      user: { id: "user-1", nome: "Utilizador" },
    });

    const response = await POST(request({
      valor: 51,
      metodoCarregamento: "vendedor",
      vendedorId: "seller-1",
      aldeiaId: "aldeia-1",
    }));

    expect(response.status).toBe(409);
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

    expect(response.status).toBe(201);
    expect(body.success).toBe(true);
    expect(mocks.pedidoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: "user-1",
        vendedorId: "seller-1",
        aldeiaId: "aldeia-1",
        valorCents: 5000,
        clientRequestId: "request-key-0001",
        requestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    }));
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
    expect(mocks.pedidoUpdate).toHaveBeenCalledWith({
      where: { id: "pedido-1" },
      data: { notificadoVendedor: true },
    });
  });
});
