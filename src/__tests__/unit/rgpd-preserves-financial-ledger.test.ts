import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  permission: vi.fn(),
  currentUser: vi.fn(),
  findRequest: vi.fn(),
  findUser: vi.fn(),
  findCashbox: vi.fn(),
  participationCount: vi.fn(),
  loadingCount: vi.fn(),
  depositCount: vi.fn(),
  vaultCount: vi.fn(),
  transaction: vi.fn(),
  tx: {} as Record<string, any>,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    direitoEsquecimento: { findUnique: mocks.findRequest },
    user: { findUnique: mocks.findUser },
    vendedorCashbox: { findUnique: mocks.findCashbox },
    participacao: { count: mocks.participationCount },
    pedidoCarregamento: { count: mocks.loadingCount },
    pedidoDepositoCofre: { count: mocks.depositCount },
    vaultTransaction: { count: mocks.vaultCount },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.currentUser,
}));

vi.mock("@/lib/rbac/checkPermission", () => ({
  requirePermission: mocks.permission,
}));

import { PATCH } from "@/app/api/rgpd/direito-esquecimento/route";

describe("RGPD erasure — preservar ledger financeiro", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser.mockResolvedValue({ id: "admin-1", role: "super_admin" });
    mocks.permission.mockResolvedValue(null);
    mocks.findRequest.mockResolvedValue({ id: "request-1", userId: "user-1", estado: "pendente" });
    mocks.findUser.mockResolvedValue({ id: "user-1", saldoCents: 0, deletedAt: null });
    mocks.findCashbox.mockResolvedValue({ saldoCents: 0 });
    mocks.participationCount.mockResolvedValue(0);
    mocks.loadingCount.mockResolvedValue(0);
    mocks.depositCount.mockResolvedValue(0);
    mocks.vaultCount.mockResolvedValue(0);

    const delegates = [
      "pushSubscription", "notificacao", "consentimento", "userPermission",
      "twoFactorAuth", "logAcesso", "refreshToken", "passwordReset",
      "participacao", "alteracaoParticipacao", "transacao", "auditLog",
      "gameAnalytics", "vendedorCashboxTransaction", "vaultTransaction",
      "pedidoDepositoCofre", "pedidoCarregamento",
    ];
    mocks.tx = Object.fromEntries(delegates.map((name) => [name, {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    }]));
    mocks.tx.direitoEsquecimento = {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    mocks.tx.user = {
      findUnique: vi.fn().mockResolvedValue({ id: "user-1", saldoCents: 0, deletedAt: null }),
      update: vi.fn().mockResolvedValue({ id: "user-1" }),
    };
    mocks.tx.vendedorCashbox = {
      findUnique: vi.fn().mockResolvedValue({ saldoCents: 0 }),
    };
    mocks.tx.participacao = {
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
    mocks.tx.pedidoCarregamento = {
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
    mocks.tx.pedidoDepositoCofre = {
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
    mocks.tx.vaultTransaction = {
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback(mocks.tx),
    );
  });

  it("não anonimiza uma conta com saldo por liquidar", async () => {
    mocks.findUser.mockResolvedValue({ id: "user-1", saldoCents: 1250, deletedAt: null });

    const response = await PATCH(new NextRequest("http://localhost/api/rgpd/direito-esquecimento", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedidoId: "request-1", acao: "processar" }),
    }));

    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("bloqueia a anonimização quando o utilizador é criador de um depósito pendente", async () => {
    mocks.tx.pedidoDepositoCofre.count.mockResolvedValue(1);

    const response = await PATCH(new NextRequest("http://localhost/api/rgpd/direito-esquecimento", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedidoId: "request-1", acao: "processar" }),
    }));

    expect(response.status).toBe(409);
    expect(mocks.tx.pedidoDepositoCofre.count).toHaveBeenCalledWith({
      where: {
        OR: [{ vendedorId: "user-1" }, { criadoPorId: "user-1" }],
        estado: "pendente",
      },
    });
    expect(mocks.tx.user.update).not.toHaveBeenCalled();
  });

  it("anonimiza PII, preserva os registos financeiros e desactiva a autenticação", async () => {
    const response = await PATCH(new NextRequest("http://localhost/api/rgpd/direito-esquecimento", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedidoId: "request-1", acao: "processar" }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      message: "Pedido processado. Dados pessoais anonimizados e histórico financeiro preservado.",
    });

    const userUpdate = mocks.tx.user.update.mock.calls[0][0];
    expect(userUpdate.where).toEqual({ id: "user-1" });
    expect(userUpdate.data).toMatchObject({
      nome: "Utilizador Anónimo",
      telefone: null,
      emailVerificado: false,
      notificacoesEmail: false,
      comissaoAtiva: false,
      deletedAt: expect.any(Date),
      deletedReason: "Anonimizado por pedido RGPD",
    });
    expect(userUpdate.data.email).toMatch(/^deleted_.*@deleted\.local$/);
    expect(userUpdate.data.password).toHaveLength(128);
    expect(userUpdate.data).not.toHaveProperty("saldo");
    expect(userUpdate.data).not.toHaveProperty("comissaoTotal");

    expect(mocks.tx.participacao.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      data: {
        userId: null,
        dadosParticipacao: "{}",
        nomeCliente: "Cliente anonimizado",
        telefoneCliente: null,
        emailCliente: null,
      },
    });
    expect(mocks.tx.auditLog.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      data: { userId: null, metadata: { anonymized: true } },
    });
    expect(mocks.tx.vendedorCashboxTransaction.updateMany).toHaveBeenCalledWith({
      where: { criadoPorId: "user-1" },
      data: { descricao: "Movimento de caixa anonimizado (RGPD)" },
    });
    expect(mocks.tx.direitoEsquecimento.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "request-1", estado: "pendente" },
        data: expect.objectContaining({ estado: "processado" }),
      }),
    );
  });
});
