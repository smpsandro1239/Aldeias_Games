// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyWebhookSignature: vi.fn(),
  claimWebhookEvent: vi.fn(),
  completeWebhookEvent: vi.fn(),
  transaction: vi.fn(),
  participationFindFirst: vi.fn(),
  participationFindMany: vi.fn(),
  participationUpdateMany: vi.fn(),
  participationUpdate: vi.fn(),
  participationCreate: vi.fn(),
  gameFindUnique: vi.fn(),
  gameUpdate: vi.fn(),
  gameUpdateMany: vi.fn(),
  eventUpdate: vi.fn(),
  eventUpdateMany: vi.fn(),
  numeroVendidoDeleteMany: vi.fn(),
  userUpdate: vi.fn(),
  transactionCreate: vi.fn(),
  transactionFindFirst: vi.fn(),
  transactionUpdateMany: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
  verifyWebhookSignature: mocks.verifyWebhookSignature,
}));

vi.mock("@/lib/webhook-helpers", () => ({
  claimWebhookEvent: mocks.claimWebhookEvent,
  completeWebhookEvent: mocks.completeWebhookEvent,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
  },
}));

import { POST as postStripeWebhook } from "@/app/api/stripe/webhook/route";

function webhookRequest(): import("next/server").NextRequest {
  return {
    text: async () => "signed-body",
    headers: new Headers({ "stripe-signature": "valid-signature" }),
  } as unknown as import("next/server").NextRequest;
}

describe("Stripe webhook — confirmação de reservas internas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = "test-stripe-webhook-secret";
    mocks.claimWebhookEvent.mockResolvedValue('lease-test-token');
    mocks.completeWebhookEvent.mockResolvedValue(true);
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_reservation_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_reservation_1",
          payment_status: "paid",
          currency: "eur",
          amount_total: 1000,
          payment_intent: "pi_reservation_1",
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
            quantidade: "2",
            expectedAmountCents: "1000",
          },
        },
      },
    });

    mocks.participationFindFirst.mockResolvedValue(null);
    mocks.participationFindMany.mockResolvedValue([]);
    mocks.participationUpdateMany.mockResolvedValue({ count: 2 });
    mocks.participationUpdate.mockResolvedValue({});
    mocks.gameFindUnique.mockResolvedValue({
      id: "jogo-1",
      nome: "Rifa de teste",
      eventoId: "evento-1",
      configuracao: JSON.stringify({ cashbackPercent: 10 }),
    });
    mocks.gameUpdate.mockResolvedValue({});
    mocks.gameUpdateMany.mockResolvedValue({ count: 1 });
    mocks.eventUpdate.mockResolvedValue({});
    mocks.eventUpdateMany.mockResolvedValue({ count: 1 });
    mocks.numeroVendidoDeleteMany.mockResolvedValue({ count: 2 });
    mocks.userUpdate.mockResolvedValue({});
    mocks.transactionCreate.mockResolvedValue({});
    mocks.transactionFindFirst.mockResolvedValue(null);
    mocks.transactionUpdateMany.mockResolvedValue({ count: 1 });

    const tx = {
      participacao: {
        findFirst: mocks.participationFindFirst,
        findMany: mocks.participationFindMany,
        updateMany: mocks.participationUpdateMany,
        update: mocks.participationUpdate,
        create: mocks.participationCreate,
      },
      jogo: {
        findUnique: mocks.gameFindUnique,
        update: mocks.gameUpdate,
        updateMany: mocks.gameUpdateMany,
      },
      evento: { update: mocks.eventUpdate, updateMany: mocks.eventUpdateMany },
      numeroVendido: { deleteMany: mocks.numeroVendidoDeleteMany },
      grelhaEuromilhoes: { findUnique: vi.fn(), update: vi.fn() },
      user: { update: mocks.userUpdate },
      transacao: {
        findFirst: mocks.transactionFindFirst,
        updateMany: mocks.transactionUpdateMany,
        create: mocks.transactionCreate,
      },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it("confirma as participações reservadas e reconhece receita/cashback uma única vez", async () => {
    mocks.participationFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: "p-1", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 11 }) },
      { id: "p-2", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 12 }) },
    ]);
    const response = await postStripeWebhook(webhookRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.received).toBe(true);
    expect(mocks.participationFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        referenciaPagamento: "123e4567-e89b-12d3-a456-426614174000",
        jogoId: "jogo-1",
        userId: "user-1",
        metodoPagamento: "stripe",
        estadoPagamento: "pendente",
      }),
    }));
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        estadoPagamento: "concluido",
        referenciaPagamento: "cs_reservation_1",
      }),
    }));
    expect(mocks.participationCreate).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        valorCents: -1000,
        tipo: "pagamento_jogo",
        referencia: "STRIPE:cs_reservation_1",
        metodoPagamento: "stripe",
        estado: "concluido",
      }),
    });
    expect(mocks.gameUpdate).toHaveBeenCalledWith({
      where: { id: "jogo-1" },
      data: { totalAngariado: { increment: 10 } },
    });
    expect(mocks.eventUpdate).toHaveBeenCalledWith({
      where: { id: "evento-1" },
      data: { totalAngariado: { increment: 10 } },
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { saldoCents: { increment: 100 } },
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        valorCents: 100,
        tipo: "cashback",
        referencia: "cs_reservation_1",
      }),
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        valorCents: -1000,
        tipo: "pagamento_jogo",
        referencia: "STRIPE:cs_reservation_1",
        metodoPagamento: "stripe",
        estado: "concluido",
      }),
    });
  });

  it("recusa reserva legada com fracção de cêntimo antes de confirmar participação", async () => {
    mocks.participationFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: "p-1", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 11 }) },
      { id: "p-2", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 12 }) },
    ]);

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(500);
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("liberta stock e números quando uma sessão de checkout expira", async () => {
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-1", dadosParticipacao: JSON.stringify({ numero: 11 }) },
      { id: "p-2", dadosParticipacao: JSON.stringify({ numero: 12 }) },
    ]);
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_expired_1",
      type: "checkout.session.expired",
      data: {
        object: {
          id: "cs_expired_1",
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
          },
        },
      },
    });
    mocks.gameFindUnique.mockResolvedValue({
      id: "jogo-1",
      nome: "Rifa de teste",
      eventoId: "evento-1",
      tipo: "rifa",
      configuracao: "{}",
    });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { estadoPagamento: "falhou" },
    }));
    expect(mocks.gameUpdateMany).toHaveBeenCalledWith({
      where: { id: "jogo-1", totalParticipacoes: { gte: 2 } },
      data: {
        stockAtual: { increment: 2 },
        totalParticipacoes: { decrement: 2 },
      },
    });
    expect(mocks.eventUpdateMany).toHaveBeenCalledWith({
      where: { id: "evento-1", totalParticipacoes: { gte: 2 } },
      data: { totalParticipacoes: { decrement: 2 } },
    });
    expect(mocks.numeroVendidoDeleteMany).toHaveBeenCalledWith({
      where: { participacaoId: { in: ["p-1", "p-2"] } },
    });
  });

  it("liberta reserva de jogo sem evento associado sem tentar decrementar evento", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_expired_without_event",
      type: "checkout.session.expired",
      data: {
        object: {
          id: "cs_expired_without_event",
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
          },
        },
      },
    });
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-no-event", dadosParticipacao: JSON.stringify({ numero: 21 }) },
    ]);
    mocks.gameFindUnique.mockResolvedValue({
      id: "jogo-1",
      eventoId: null,
      tipo: "rifa",
      configuracao: "{}",
    });
    mocks.participationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.gameUpdateMany.mockResolvedValue({ count: 1 });
    mocks.numeroVendidoDeleteMany.mockResolvedValue({ count: 1 });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.gameUpdateMany).toHaveBeenCalledWith({
      where: { id: "jogo-1", totalParticipacoes: { gte: 1 } },
      data: {
        stockAtual: { increment: 1 },
        totalParticipacoes: { decrement: 1 },
      },
    });
    expect(mocks.eventUpdateMany).not.toHaveBeenCalled();
  });

  it("repõe apenas os resultados efectivamente consumidos do pool da raspadinha", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_raspadinha_expired",
      type: "checkout.session.expired",
      data: {
        object: {
          id: "cs_raspadinha_expired",
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
          },
        },
      },
    });
    mocks.participationFindMany.mockResolvedValue([
      {
        id: "p-forced-loss",
        dadosParticipacao: JSON.stringify({ poolDrawn: false, hasWin: false, winningPrize: null }),
      },
      {
        id: "p-pool-draw",
        dadosParticipacao: JSON.stringify({
          poolDrawn: true,
          hasWin: true,
          winningPrize: { nome: "5 Euro" },
        }),
      },
    ]);
    mocks.gameFindUnique.mockResolvedValue({
      id: "jogo-1",
      eventoId: "evento-1",
      tipo: "raspadinha",
      configuracao: JSON.stringify({ pool: ["Sem prémio"] }),
    });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.gameUpdate).toHaveBeenCalledWith({
      where: { id: "jogo-1" },
      data: {
        configuracao: JSON.stringify({ pool: ["Sem prémio", "5 Euro"] }),
      },
    });
  });

  it("confirma um carregamento Stripe apenas contra a reserva interna e credita o saldo uma vez", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_topup_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_topup_1",
          payment_status: "paid",
          currency: "eur",
          amount_total: 2500,
          payment_intent: "pi_topup_1",
          metadata: {
            userId: "user-1",
            tipo: "carregamento_saldo",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
            expectedAmountCents: "2500",
          },
        },
      },
    });
    mocks.transactionFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "topup-1", userId: "user-1", valorCents: 2500 });
    mocks.transactionUpdateMany.mockResolvedValue({ count: 1 });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.transactionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "topup-1",
        userId: "user-1",
        referencia: "123e4567-e89b-12d3-a456-426614174000",
        estado: "pendente",
      }),
      data: expect.objectContaining({
        referencia: "cs_topup_1",
        estado: "concluido",
      }),
    }));
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { saldoCents: { increment: 2500 } },
    });
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });

  it("rejeita uma sessão cujo montante não corresponde ao valor esperado", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_bad_amount",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_bad_amount",
          payment_status: "paid",
          currency: "eur",
          amount_total: 999,
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
            quantidade: "2",
            expectedAmountCents: "1000",
          },
        },
      },
    });

    const response = await postStripeWebhook(webhookRequest());
    expect(response.status).toBe(500);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.completeWebhookEvent).toHaveBeenCalledWith(
      "stripe",
      "evt_stripe_bad_amount",
      "lease-test-token",
      "failed",
      expect.objectContaining({ error: expect.any(String) }),
    );
  });
  it("confirma uma reserva quando o pagamento assíncrono Stripe chega como async_payment_succeeded", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_async_success_1",
      type: "checkout.session.async_payment_succeeded",
      data: {
        object: {
          id: "cs_async_success_1",
          payment_status: "paid",
          currency: "eur",
          amount_total: 1000,
          payment_intent: "pi_async_success_1",
          metadata: {
            userId: "user-1",
            jogoId: "jogo-1",
            tipo: "participacao",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
            quantidade: "2",
            expectedAmountCents: "1000",
          },
        },
      },
    });
    mocks.participationFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: "p-1", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 11 }) },
      { id: "p-2", valorPagoCents: 500, dadosParticipacao: JSON.stringify({ numero: 12 }) },
    ]);

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        referenciaPagamento: "123e4567-e89b-12d3-a456-426614174000",
        estadoPagamento: "pendente",
      }),
      data: expect.objectContaining({
        estadoPagamento: "concluido",
        referenciaPagamento: "cs_async_success_1",
      }),
    }));
    expect(mocks.transactionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        referencia: "STRIPE:cs_async_success_1",
        estado: "concluido",
      }),
    }));
  });

  it("não aceita participações Stripe concluídas sem movimento correspondente no ledger", async () => {
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-1", valorPagoCents: 500 },
      { id: "p-2", valorPagoCents: 500 },
    ]);
    mocks.transactionFindFirst.mockResolvedValue(null);

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(500);
    expect(mocks.transactionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: "user-1",
        tipo: "pagamento_jogo",
        referencia: "STRIPE:cs_reservation_1",
        metodoPagamento: "stripe",
        estado: "concluido",
      }),
      select: { id: true, valorCents: true },
    }));
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.gameUpdate).not.toHaveBeenCalled();
  });

  it("rejeita replay Stripe quando só parte das participações está concluída", async () => {
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-1", valorPagoCents: 500 },
    ]);

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(500);
    expect(mocks.transactionFindFirst).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.gameUpdate).not.toHaveBeenCalled();
  });

  it("rejeita replay Stripe quando o ledger não corresponde ao montante concluído", async () => {
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-1", valorPagoCents: 500 },
      { id: "p-2", valorPagoCents: 500 },
    ]);
    mocks.transactionFindFirst.mockResolvedValue({ id: "ledger-1", valorCents: -999 });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(500);
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.gameUpdate).not.toHaveBeenCalled();
  });

  it("aceita replay Stripe apenas quando quantidade, montante e ledger coincidem", async () => {
    mocks.participationFindMany.mockResolvedValue([
      { id: "p-1", valorPagoCents: 500 },
      { id: "p-2", valorPagoCents: 500 },
    ]);
    mocks.transactionFindFirst.mockResolvedValue({ id: "ledger-1", valorCents: -1000 });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.transactionFindFirst).toHaveBeenCalled();
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.gameUpdate).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("rejeita replay de carregamento Stripe concluído com montante divergente", async () => {
    mocks.verifyWebhookSignature.mockReturnValue({
      id: "evt_stripe_topup_replay_mismatch",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_topup_replay_mismatch",
          payment_status: "paid",
          currency: "eur",
          amount_total: 2500,
          metadata: {
            userId: "user-1",
            tipo: "carregamento_saldo",
            paymentOperationId: "123e4567-e89b-12d3-a456-426614174000",
            expectedAmountCents: "2500",
          },
        },
      },
    });
    mocks.transactionFindFirst.mockResolvedValue({
      id: "topup-already-processed",
      valorCents: 2499,
    });

    const response = await postStripeWebhook(webhookRequest());

    expect(response.status).toBe(500);
    expect(mocks.transactionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: "user-1",
        referencia: "cs_topup_replay_mismatch",
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        estado: "concluido",
      }),
      select: { id: true, valorCents: true },
    }));
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

});
