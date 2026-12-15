// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  sourceTransactionFindUnique: vi.fn(),
  participationFindUnique: vi.fn(),
  commissionConfigFindUnique: vi.fn(),
  commissionTransactionFindFirst: vi.fn(),
  commissionTransactionCreate: vi.fn(),
  vendorUpdate: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
  commissionTransactionFindFirstOutside: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    transacao: {
      findUnique: mocks.sourceTransactionFindUnique,
      findFirst: mocks.commissionTransactionFindFirstOutside,
    },
    comissao: { findUnique: mocks.commissionConfigFindUnique },
    participacao: { findUnique: mocks.participationFindUnique },
    $transaction: mocks.transaction,
  },
}));

import { PATCH } from "@/app/api/admin/vendedores/route";

function request(body: unknown): import("next/server").NextRequest {
  return {
    json: async () => body,
    headers: new Headers({ "x-forwarded-for": "203.0.113.20" }),
  } as unknown as import("next/server").NextRequest;
}

describe("PATCH /api/admin/vendedores — comissão idempotente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: "admin-1",
      nome: "Admin",
      email: "admin@teste.invalid",
      role: "aldeia_admin",
      aldeiaId: "aldeia-1",
    });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.sourceTransactionFindUnique.mockResolvedValue({
      id: "payment-1",
      tipo: "pagamento_jogo",
      valorCents: -2000,
      referencia: "part-1",
      userId: "seller-1",
      user: {
        id: "seller-1",
        role: "vendedor",
        aldeiaId: "aldeia-1",
        comissaoAtiva: true,
        comissaoPercentual: 10,
      },
    });
    mocks.commissionConfigFindUnique.mockResolvedValue({
      percentual: 10,
      aldeiaId: "aldeia-1",
    });
    mocks.participationFindUnique.mockResolvedValue({
      id: 'part-1', vendedorId: 'seller-1', estadoPagamento: 'concluido', valorPagoCents: 2000, jogoId: 'game-1',
      jogo: { evento: { aldeiaId: 'aldeia-1' } },
    });
    mocks.commissionTransactionFindFirst.mockResolvedValue(null);
    mocks.commissionTransactionCreate.mockResolvedValue({
      id: "commission-1",
      valorCents: 200,
      estado: "pendente",
    });
    mocks.vendorUpdate.mockResolvedValue({});
    mocks.auditCreate.mockResolvedValue({});
    const tx = {
      transacao: {
        findFirst: mocks.commissionTransactionFindFirst,
        create: mocks.commissionTransactionCreate,
      },
      user: { update: mocks.vendorUpdate },
      auditLog: { create: mocks.auditCreate },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it("cria movimento de comissão pendente e actualiza comissaoTotal uma única vez", async () => {
    const response = await PATCH(request({ vendaId: "payment-1" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.alreadyProcessed).toBe(false);
    expect(body.comissao).toBe(2);
    expect(mocks.vendorUpdate).toHaveBeenCalledWith({
      where: { id: "seller-1" },
      data: { comissaoTotalCents: { increment: 200 } },
    });
    expect(mocks.commissionTransactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "seller-1",
        valorCents: 200,
        tipo: "comissao",
        referencia: "COMISSAO:POS:part-1",
        estado: "pendente",
      }),
      select: { id: true, valorCents: true, estado: true },
    });
  });

  it("recusa comissão manual quando a referência não identifica uma participação paga do vendedor", async () => {
    mocks.participationFindUnique.mockResolvedValue(null);
    const response = await PATCH(request({ vendaId: "payment-1" }));
    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.commissionTransactionCreate).not.toHaveBeenCalled();
  });

  it("rejeita venda com valorCents não negativo antes de calcular comissão", async () => {
    mocks.sourceTransactionFindUnique.mockResolvedValue({
      id: "payment-1",
      tipo: "pagamento_jogo",
      valorCents: 2000,
      userId: "seller-1",
      user: {
        id: "seller-1",
        role: "vendedor",
        aldeiaId: "aldeia-1",
        comissaoAtiva: true,
        comissaoPercentual: 10,
      },
    });

    const response = await PATCH(request({ vendaId: "payment-1" }));

    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.vendorUpdate).not.toHaveBeenCalled();
    expect(mocks.commissionTransactionCreate).not.toHaveBeenCalled();
  });

  it("devolve a comissão existente sem duplicar o saldo acumulado", async () => {
    mocks.commissionTransactionFindFirst.mockResolvedValue({
      id: "commission-existing",
      valorCents: 200,
      estado: "pendente",
    });

    const response = await PATCH(request({ vendaId: "payment-1" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.alreadyProcessed).toBe(true);
    expect(mocks.vendorUpdate).not.toHaveBeenCalled();
    expect(mocks.commissionTransactionCreate).not.toHaveBeenCalled();
  });

  it("avalia a permissão no âmbito da aldeia da venda", async () => {
    const response = await PATCH(request({ vendaId: "payment-1" }));

    expect(response.status).toBe(200);
    expect(mocks.requirePermission).toHaveBeenCalledWith(
      "admin-1", "MANAGE_ALDEIA", "aldeia-1",
    );
  });

  it("trata comissão configurada a 0% como operação sem movimento financeiro", async () => {
    const response = await PATCH(request({
      vendaId: "payment-1",
      comissaoPercentual: 0,
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.comissao).toBe(0);
    expect(body.data).toBeNull();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejeita percentagem superior ao limite da configuração", async () => {
    const response = await PATCH(request({
      vendaId: "payment-1",
      comissaoPercentual: 51,
    }));

    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("impede o administrador de calcular comissão para vendedor de outra aldeia", async () => {
    mocks.participationFindUnique.mockResolvedValue({
      id: 'part-1', vendedorId: 'seller-2', estadoPagamento: 'concluido', valorPagoCents: 2000, jogoId: 'game-1',
      jogo: { evento: { aldeiaId: 'aldeia-2' } },
    });
    mocks.sourceTransactionFindUnique.mockResolvedValue({
      id: "payment-1",
      tipo: "pagamento_jogo",
      valorCents: -2000,
      referencia: "part-1",
      userId: "seller-2",
      user: {
        id: "seller-2",
        role: "vendedor",
        aldeiaId: "aldeia-2",
        comissaoAtiva: true,
        comissaoPercentual: 10,
      },
    });

    const response = await PATCH(request({ vendaId: "payment-1" }));

    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
