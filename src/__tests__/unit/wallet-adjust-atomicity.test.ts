// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: null as any,
  getFullUserFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  transaction: vi.fn(),
  userUpdateMany: vi.fn(),
  userFindUniqueOrThrow: vi.fn(),
  userFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  transactionCreate: vi.fn(),
  notificationCreate: vi.fn(),
  idempotencyFindUnique: vi.fn(),
  idempotencyCreate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    user: {
      findUnique: mocks.userFindUnique,
      findUniqueOrThrow: mocks.userFindUniqueOrThrow,
      findMany: mocks.userFindMany,
    },
    transacao: { create: mocks.transactionCreate },
    notificacao: { create: mocks.notificationCreate },
    posOperation: { findUnique: mocks.idempotencyFindUnique },
  },
}));

import { POST } from "@/app/api/wallet/adjust/route";

function request(body: unknown, idempotencyKey?: string): import("next/server").NextRequest {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.10" });
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  return {
    json: async () => body,
    headers,
  } as unknown as import("next/server").NextRequest;
}

describe("POST /api/wallet/adjust — atomicidade e isolamento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "seller-1",
      nome: "Vendedor",
      email: "vendedor@teste.invalid",
      role: "vendedor",
      aldeiaId: "aldeia-1",
      saldoCents: 10000,
    });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.userUpdateMany.mockResolvedValue({ count: 1 });
    mocks.userFindUniqueOrThrow.mockResolvedValue({ id: "seller-1", saldoCents: 2000 });
    mocks.userFindUnique.mockResolvedValue({
      id: "target-1",
      aldeiaId: "aldeia-1",
      saldoCents: 1000,
    });
    mocks.userFindMany.mockResolvedValue([{ id: "admin-1" }]);
    mocks.transactionCreate.mockResolvedValue({ id: "transacao-1" });
    mocks.notificationCreate.mockResolvedValue({});
    mocks.idempotencyFindUnique.mockResolvedValue(null);
    mocks.idempotencyCreate.mockResolvedValue({ id: "operation-1" });
    const tx = {
      user: {
        updateMany: mocks.userUpdateMany,
        findUniqueOrThrow: mocks.userFindUniqueOrThrow,
      },
      transacao: { create: mocks.transactionCreate },
      posOperation: { create: mocks.idempotencyCreate },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it("faz débito condicional por aldeia dentro da transacção ao entregar saldo", async () => {
    const response = await POST(request({
      valorCents: -8000,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
      descricao: "Entrega ao administrador",
    }));

    expect(response.status).toBe(200);
    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "seller-1",
        aldeiaId: "aldeia-1",
        deletedAt: null,
        saldoCents: { gte: 8000 },
      },
      data: { saldoCents: { decrement: 8000 } },
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "seller-1",
        valorCents: -8000,
        tipo: "transferencia_vendedor_admin",
        dadosAdicionais: expect.objectContaining({ aldeiaId: "aldeia-1" }),
      }),
    });
  });

  it("regista débito administrativo com sinal negativo e bloqueia saldo insuficiente na mesma query", async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      nome: "Administrador",
      email: "admin@teste.invalid",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
      saldoCents: 0,
    });
    mocks.userFindUnique.mockResolvedValue({
      id: "target-1",
      aldeiaId: "aldeia-1",
      saldoCents: 10000,
    });
    mocks.userFindUniqueOrThrow.mockResolvedValue({ id: "target-1", saldoCents: 8950 });

    const response = await POST(request({
      userId: "target-1",
      valorCents: 1050,
      tipo: "debito",
      descricao: "Correcção de saldo",
    }));

    expect(response.status).toBe(200);
    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "target-1",
        aldeiaId: "aldeia-1",
        deletedAt: null,
        saldoCents: { gte: 1050 },
      },
      data: { saldoCents: { increment: -1050 } },
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "target-1",
        valorCents: -1050,
        tipo: "levantamento",
        dadosAdicionais: expect.objectContaining({
          auditTrail: expect.objectContaining({
            saldoAntesCents: 10000,
            saldoDepoisCents: 8950,
            valorAjusteCents: -1050,
            tipoAjuste: "debito",
          }),
        }),
      }),
    });
  });

  it("rejeita débito administrativo concorrente quando o saldo já não chega", async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      nome: "Administrador",
      email: "admin@teste.invalid",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
      saldoCents: 0,
    });
    mocks.userFindUnique.mockResolvedValue({
      id: "target-1",
      aldeiaId: "aldeia-1",
      saldoCents: 500,
    });
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request({
      userId: "target-1",
      valorCents: 1000,
      tipo: "debito",
      descricao: "Débito sem saldo",
    }));

    expect(response.status).toBe(400);
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("não cria movimento quando o débito condicional perde a corrida por saldo", async () => {
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request({
      valorCents: -8000,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
    }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("Saldo insuficiente");
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("guarda a resposta idempotente na mesma transacção do débito", async () => {
    const response = await POST(request({
      valorCents: -2500,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
      descricao: "Entrega idempotente",
    }, "wallet-adjust-key-001"));

    expect(response.status).toBe(200);
    expect(mocks.idempotencyCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        scope: "wallet-adjust:seller-1",
        key: "wallet-adjust-key-001",
        requestHash: expect.any(String),
        statusCode: 200,
        response: expect.objectContaining({
          success: true,
          message: "Entregue 25€ com sucesso",
          novoSaldo: 20,
        }),
      }),
    });
  });

  it("reproduz a resposta guardada sem repetir o movimento financeiro", async () => {
    const requestWithKey = request({
      valorCents: -2500,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
      descricao: "Entrega idempotente",
    }, "wallet-adjust-key-002");
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(JSON.stringify({
      userId: "seller-1",
      targetUserId: null,
      valorCents: -2500,
      tipo: "entrega_admin",
      descricao: "Entrega idempotente",
      aldeiaId: "aldeia-1",
    })).digest("hex");
    mocks.idempotencyFindUnique.mockResolvedValue({
      requestHash: hash,
      response: { success: true, replayed: true },
      statusCode: 200,
    });

    const response = await POST(requestWithKey);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true, replayed: true });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("rejeita a reutilização da chave com conteúdo diferente", async () => {
    mocks.idempotencyFindUnique.mockResolvedValue({
      requestHash: "hash-de-outra-operacao",
      response: { success: true },
      statusCode: 200,
    });

    const response = await POST(request({
      valorCents: -2500,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
      descricao: "Entrega alterada",
    }, "wallet-adjust-key-003"));

    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("não permite movimentos financeiros em contas anonimizadas", async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      nome: "Administrador",
      email: "admin@teste.invalid",
      role: "super_admin",
      aldeiaId: null,
      saldoCents: 0,
    });
    mocks.userFindUnique.mockResolvedValue({
      id: "target-1",
      aldeiaId: "aldeia-1",
      saldoCents: 5000,
      deletedAt: new Date(),
    });
    mocks.userUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request({
      userId: "target-1",
      valorCents: 1000,
      tipo: "credito",
      descricao: "Crédito de teste",
    }));

    expect(response.status).toBe(400);
    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { id: "target-1", deletedAt: null },
      data: { saldoCents: { increment: 1000 } },
    });
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("não permite ao vendedor escolher outra aldeia para notificação ou débito", async () => {
    const response = await POST(request({
      valorCents: -2000,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-2",
    }));

    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });

  it("recupera a resposta persistida quando duas chamadas disputam a mesma chave", async () => {
    const body = {
      valorCents: -2500,
      tipo: "entrega_admin",
      aldeiaId: "aldeia-1",
      descricao: "Entrega concorrente",
    };
    const key = "wallet-adjust-race-001";
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(JSON.stringify({
      userId: "seller-1",
      targetUserId: null,
      valorCents: -2500,
      tipo: "entrega_admin",
      descricao: "Entrega concorrente",
      aldeiaId: "aldeia-1",
    })).digest("hex");
    mocks.idempotencyFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        requestHash: hash,
        response: { success: true, message: "Entregue 25€ com sucesso", novoSaldo: 20 },
        statusCode: 200,
      });
    mocks.transaction.mockRejectedValueOnce({ code: "P2002" });

    const response = await POST(request(body, key));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Entregue 25€ com sucesso",
      novoSaldo: 20,
    });
    expect(mocks.idempotencyFindUnique).toHaveBeenCalledTimes(2);
  });

});
