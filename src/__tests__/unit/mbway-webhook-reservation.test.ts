// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  validateWebhookSignature: vi.fn(),
  processWebhookCallback: vi.fn(),
  claimWebhookEvent: vi.fn(),
  completeWebhookEvent: vi.fn(),
  transaction: vi.fn(),
  transactionFindFirst: vi.fn(),
  transactionUpdate: vi.fn(),
  transactionCreate: vi.fn(),
  participationFindFirst: vi.fn(),
  participationFindMany: vi.fn(),
  participationFindUnique: vi.fn(),
  transactionFindMany: vi.fn(),
  participationUpdateMany: vi.fn(),
  participationUpdate: vi.fn(),
  gameFindUnique: vi.fn(),
  gameUpdateMany: vi.fn(),
  gameUpdate: vi.fn(),
  eventUpdateMany: vi.fn(),
  numeroVendidoDeleteMany: vi.fn(),
}));

vi.mock("@/lib/mbway", () => ({
  validateWebhookSignature: mocks.validateWebhookSignature,
  processWebhookCallback: mocks.processWebhookCallback,
}));

vi.mock("@/lib/webhook-helpers", () => ({
  claimWebhookEvent: mocks.claimWebhookEvent,
  completeWebhookEvent: mocks.completeWebhookEvent,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    transacao: {
      findFirst: mocks.transactionFindFirst,
      findMany: mocks.transactionFindMany,
      update: mocks.transactionUpdate,
    },
    participacao: {
      findFirst: mocks.participationFindFirst,
      findMany: mocks.participationFindMany,
      findUnique: mocks.participationFindUnique,
      updateMany: mocks.participationUpdateMany,
    },
  },
}));

import { POST } from "@/app/api/mbway/webhook/route";

function request(): import("next/server").NextRequest {
  const rawBody = `{
    "transactionId": "mbway-failed-1",
    "reference": "AG-FAILED-1",
    "status": "failed",
    "amount": 10,
    "phoneNumber": "+351912345678",
    "timestamp": "2026-12-02T00:00:00.000Z"
  }`;
  return {
    text: async () => rawBody,
    headers: new Headers({ "x-mbway-signature": "valid-signature" }),
  } as unknown as import("next/server").NextRequest;
}

describe("MB WAY webhook — compensação de reservas falhadas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MBWAY_WEBHOOK_SECRET = "test-mbway-secret";
    mocks.validateWebhookSignature.mockReturnValue(true);
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: "mbway-failed-1",
      reference: "AG-FAILED-1",
      status: "failed",
    });
    mocks.claimWebhookEvent.mockResolvedValue('lease-test-token');
    mocks.completeWebhookEvent.mockResolvedValue(true);
    mocks.transactionFindFirst.mockResolvedValue(null);
    mocks.transactionFindMany.mockResolvedValue([]);
    mocks.participationFindFirst.mockResolvedValue({
      id: "p-1",
      userId: "user-1",
      jogoId: "jogo-1",
      metodoPagamento: "mbway",
      estadoPagamento: "processando",
    });
    mocks.participationFindMany.mockResolvedValue([{
      id: "p-1",
      dadosParticipacao: JSON.stringify({ numero: 7 }),
      grelhaId: null,
    }]);
    mocks.participationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.participationUpdate.mockResolvedValue({});
    mocks.gameFindUnique.mockResolvedValue({
      id: "jogo-1",
      eventoId: "evento-1",
      tipo: "rifa",
      configuracao: "{}",
    });
    mocks.gameUpdateMany.mockResolvedValue({ count: 1 });
    mocks.eventUpdateMany.mockResolvedValue({ count: 1 });
    mocks.numeroVendidoDeleteMany.mockResolvedValue({ count: 1 });

    const tx = {
      participacao: {
        findMany: mocks.participationFindMany,
        findUnique: mocks.participationFindUnique,
        updateMany: mocks.participationUpdateMany,
        update: mocks.participationUpdate,
      },
      jogo: {
        findUnique: mocks.gameFindUnique,
        update: mocks.gameUpdate,
        updateMany: mocks.gameUpdateMany,
      },
      evento: { updateMany: mocks.eventUpdateMany },
      transacao: {
        findFirst: mocks.transactionFindFirst,
        create: mocks.transactionCreate,
      },
      numeroVendido: { deleteMany: mocks.numeroVendidoDeleteMany },
      grelhaEuromilhoes: { findUnique: vi.fn(), update: vi.fn() },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it("rejeita callback concluído quando a reserva tem fracção de cêntimo", async () => {
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: "mbway-failed-1",
      reference: "AG-FAILED-1",
      status: "completed",
    });
    mocks.participationFindFirst.mockResolvedValue({
      id: "p-1",
      userId: "user-1",
      jogoId: "jogo-1",
      metodoPagamento: "mbway",
      estadoPagamento: "pendente",
      valorPagoCents: 1000.5,
    });
    mocks.transactionFindFirst.mockResolvedValue(null);

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("marca a participação como falhada e devolve stock/número reservado", async () => {
    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("failed");
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "p-1",
        estadoPagamento: { in: ["pendente", "processando"] },
      },
      data: { referenciaPagamento: "mbway-failed-1" },
    });
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: { in: ["p-1"] },
        estadoPagamento: { in: ["pendente", "processando"] },
      }),
      data: { estadoPagamento: "falhou" },
    }));
    expect(mocks.gameUpdateMany).toHaveBeenCalledWith({
      where: { id: "jogo-1", totalParticipacoes: { gte: 1 } },
      data: {
        stockAtual: { increment: 1 },
        totalParticipacoes: { decrement: 1 },
      },
    });
    expect(mocks.eventUpdateMany).toHaveBeenCalledWith({
      where: { id: "evento-1", totalParticipacoes: { gte: 1 } },
      data: { totalParticipacoes: { decrement: 1 } },
    });
    expect(mocks.numeroVendidoDeleteMany).toHaveBeenCalledWith({
      where: { participacaoId: { in: ["p-1"] } },
    });
    expect(mocks.completeWebhookEvent).toHaveBeenCalledWith(
      "mbway",
      "mbway-failed-1:failed",
      "lease-test-token",
      "completed",
      { paymentStatus: "failed" },
    );
  });
  it("não aceita corrida de confirmação MB WAY se a participação ficou concluída sem ledger", async () => {
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: "mbway-failed-1",
      reference: "AG-FAILED-1",
      status: "completed",
    });
    mocks.participationFindMany.mockResolvedValue([{ id: "p-1" }]);
    mocks.participationFindFirst.mockResolvedValue({
      id: "p-1",
      userId: "user-1",
      jogoId: "jogo-1",
      metodoPagamento: "mbway",
      estadoPagamento: "pendente",
      valorPagoCents: 1000,
      vendedorId: null,
    });
    mocks.participationUpdateMany.mockResolvedValue({ count: 0 });
    mocks.participationFindUnique.mockResolvedValue({ estadoPagamento: "concluido" });
    mocks.transactionFindMany.mockResolvedValue([]);
    mocks.transactionFindFirst.mockResolvedValue(null);

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(mocks.transactionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tipo: "pagamento_jogo",
        referencia: "MBWAY:mbway-failed-1",
        metodoPagamento: "mbway",
        estado: "concluido",
      }),
    }));
  });

  it("não ignora callback de falha tardio quando a participação concluída não tem ledger", async () => {
    mocks.participationFindFirst.mockResolvedValue({
      id: "p-1",
      userId: "user-1",
      jogoId: "jogo-1",
      metodoPagamento: "mbway",
      estadoPagamento: "concluido",
    });
    mocks.transactionFindFirst.mockResolvedValue(null);

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe("Erro interno do servidor");
    expect(mocks.transactionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: "user-1",
        tipo: "pagamento_jogo",
        referencia: "MBWAY:mbway-failed-1",
        metodoPagamento: "mbway",
        estado: "concluido",
      },
      select: { id: true, valorCents: true },
    }));
    expect(mocks.completeWebhookEvent).toHaveBeenCalledWith(
      "mbway",
      "mbway-failed-1:failed",
      "lease-test-token",
      "failed",
      { error: "PARTICIPACAO_MBWAY_CONCLUIDA_SEM_MOVIMENTO_LEDGER_VALIDO" },
    );
  });

  it("rejeita replay concluído quando o ledger MB WAY tem montante divergente", async () => {
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: "mbway-failed-1",
      reference: "AG-FAILED-1",
      status: "completed",
    });
    mocks.participationFindMany.mockResolvedValue([{ id: "p-1", valorPagoCents: 1000 }]);
    mocks.participationFindFirst.mockResolvedValue({
      id: "p-1",
      userId: "user-1",
      jogoId: "jogo-1",
      metodoPagamento: "mbway",
      estadoPagamento: "concluido",
      valorPagoCents: 1000,
      vendedorId: null,
    });
    mocks.transactionFindFirst.mockResolvedValue({ id: "ledger-1", valorCents: -900 });

    const response = await POST(request());

    expect(response.status).toBe(500);
    // O webhook resolve primeiro a cobrança interna pela referência do
    // fornecedor. A consulta inclui ambas as referências aceites e limita-se
    // a carregamentos MB WAY; o ledger é validado no ramo correspondente.
    expect(mocks.transactionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tipo: "carregamento_saldo",
        metodoPagamento: "mbway",
        OR: [
          { referencia: "mbway-failed-1" },
          { referencia: "AG-FAILED-1" },
        ],
      }),
    }));
  });

});
