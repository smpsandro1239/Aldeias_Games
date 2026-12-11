// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyWebhookSignature: vi.fn(),
  claimWebhookEvent: vi.fn(),
  completeWebhookEvent: vi.fn(),
  transaction: vi.fn(),
  transacaoFindFirst: vi.fn(),
  transacaoUpdateMany: vi.fn(),
  transacaoCreate: vi.fn(),
  userUpdate: vi.fn(),
  auth: vi.fn(),
  posOperationFindUnique: vi.fn(),
  posOperationCreate: vi.fn(),
  posOperationUpdate: vi.fn(),
  stripeCheckoutCreate: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
  verifyWebhookSignature: mocks.verifyWebhookSignature,
  createCheckoutSession: async (params: Record<string, unknown>) => {
    const session = await mocks.stripeCheckoutCreate({
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "eur",
          product_data: { name: params.descricao },
          unit_amount: params.valorCents,
        },
        quantity: 1,
      }],
      mode: "payment",
      success_url: params.successUrl,
      cancel_url: params.cancelUrl,
      metadata: params.metadata,
    }, params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined);
    return session;
  },
  getCheckoutSession: vi.fn(),
}));
vi.mock("@/lib/webhook-helpers", () => ({
  claimWebhookEvent: mocks.claimWebhookEvent,
  completeWebhookEvent: mocks.completeWebhookEvent,
}));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: mocks.auth,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    transacao: {
      updateMany: mocks.transacaoUpdateMany,
    },
    posOperation: {
      findUnique: mocks.posOperationFindUnique,
      create: mocks.posOperationCreate,
      update: mocks.posOperationUpdate,
    },
  },
}));

import { POST as postWebhook } from "@/app/api/stripe/webhook/route";
import { POST as createStripeCheckout } from "@/app/api/pagamentos/stripe/route";

const USER_ID = "stripe-test-user";
const OPERATION_ID = "123e4567-e89b-12d3-a456-426614174000";
const EVENT_ID = "evt_checkout_topup_001";
const SESSION_ID = "cs_checkout_topup_001";
const AMOUNT_CENTS = 2500;

function webhookRequest(): import("next/server").NextRequest {
  return {
    text: async () => "stripe-event-body",
    headers: new Headers({ "stripe-signature": "test-signature" }),
  } as unknown as import("next/server").NextRequest;
}

function checkoutEvent(type: string = "checkout.session.completed") {
  return {
    id: EVENT_ID,
    type,
    data: {
      object: {
        id: SESSION_ID,
        payment_status: "paid",
        currency: "eur",
        amount_total: AMOUNT_CENTS,
        payment_intent: "pi_checkout_topup_001",
        metadata: {
          userId: USER_ID,
          tipo: "carregamento_saldo",
          paymentOperationId: OPERATION_ID,
          expectedAmountCents: String(AMOUNT_CENTS),
        },
      },
    },
  };
}

function configureTopupTransaction() {
  const tx = {
    transacao: {
      findFirst: mocks.transacaoFindFirst,
      updateMany: mocks.transacaoUpdateMany,
      create: mocks.transacaoCreate,
    },
    user: { update: mocks.userUpdate },
  };
  mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  mocks.transacaoFindFirst
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({
      id: "reservation-1",
      userId: USER_ID,
      valorCents: AMOUNT_CENTS,
      referencia: OPERATION_ID,
      estado: "pendente",
    });
  mocks.transacaoUpdateMany.mockResolvedValue({ count: 1 });
  mocks.userUpdate.mockResolvedValue({});
}

describe("F4-S2 — Stripe checkout.session A1-A5", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_unit_test";
    process.env.NEXT_PUBLIC_BASE_URL = "https://aldeiasgame.test";
    mocks.claimWebhookEvent.mockResolvedValue("lease-test-token");
    mocks.completeWebhookEvent.mockResolvedValue(true);
    mocks.verifyWebhookSignature.mockReturnValue(checkoutEvent());
    mocks.transacaoUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transacaoCreate.mockResolvedValue({});
    mocks.userUpdate.mockResolvedValue({});
    mocks.auth.mockResolvedValue({ id: USER_ID });
  });

  it("A1 — rejeita assinatura inválida sem movimentos financeiros", async () => {
    mocks.verifyWebhookSignature.mockImplementation(() => {
      throw new Error("signature verification failed");
    });

    const response = await postWebhook(webhookRequest());

    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.transacaoUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transacaoCreate).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.claimWebhookEvent).not.toHaveBeenCalled();
  });

  it("A2 — replay do mesmo event.id credita uma única vez", async () => {
    configureTopupTransaction();
    mocks.claimWebhookEvent
      .mockResolvedValueOnce("lease-first-delivery")
      .mockResolvedValueOnce(null);

    const first = await postWebhook(webhookRequest());
    const second = await postWebhook(webhookRequest());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(mocks.claimWebhookEvent).toHaveBeenCalledTimes(2);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.userUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { saldoCents: { increment: AMOUNT_CENTS } },
    });
    expect(mocks.completeWebhookEvent).toHaveBeenCalledWith(
      "stripe", EVENT_ID, "lease-first-delivery", "completed",
    );
  });

  it("A3 — checkout.session.completed confirma a reserva e credita o montante exacto", async () => {
    configureTopupTransaction();

    const response = await postWebhook(webhookRequest());

    expect(response.status).toBe(200);
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "reservation-1",
        userId: USER_ID,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        referencia: OPERATION_ID,
        estado: "pendente",
      }),
      data: expect.objectContaining({
        referencia: SESSION_ID,
        estado: "concluido",
      }),
    }));
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { saldoCents: { increment: AMOUNT_CENTS } },
    });
    expect(mocks.transacaoCreate).not.toHaveBeenCalled();
  });

  it("A4 — async_payment_failed fecha a reserva sem crédito e o replay não repete efeitos", async () => {
    mocks.verifyWebhookSignature.mockReturnValue(
      checkoutEvent("checkout.session.async_payment_failed"),
    );
    mocks.transacaoUpdateMany.mockResolvedValue({ count: 1 });
    mocks.claimWebhookEvent
      .mockResolvedValueOnce("lease-failed-event")
      .mockResolvedValueOnce(null);

    const first = await postWebhook(webhookRequest());
    const second = await postWebhook(webhookRequest());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: USER_ID,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        referencia: OPERATION_ID,
        estado: "pendente",
      }),
      data: expect.objectContaining({
        estado: "falhou",
      }),
    }));
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.transacaoCreate).not.toHaveBeenCalled();
  });

  it("A5 — cria checkout com SDK Stripe mockado e reserva consistente", async () => {
    mocks.posOperationFindUnique.mockResolvedValue(null);
    mocks.posOperationCreate.mockResolvedValue({});
    mocks.posOperationUpdate.mockResolvedValue({});
    mocks.transacaoCreate.mockResolvedValue({});
    mocks.stripeCheckoutCreate.mockResolvedValue({
      id: SESSION_ID,
      url: "https://checkout.stripe.test/session",
    });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      posOperation: { create: mocks.posOperationCreate },
      transacao: { create: mocks.transacaoCreate },
    }));

    const request = {
      json: async () => ({
        valor: AMOUNT_CENTS / 100,
        descricao: "Carregamento de saldo de teste",
        metadata: { tipo: "carregamento_saldo" },
      }),
      headers: new Headers({ "idempotency-key": "f4s2-a5-key-0001" }),
    } as unknown as import("next/server").NextRequest;

    const response = await createStripeCheckout(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        sessionId: SESSION_ID,
        url: "https://checkout.stripe.test/session",
      },
    });
    expect(mocks.stripeCheckoutCreate).toHaveBeenCalledTimes(1);
    expect(mocks.stripeCheckoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [{
          price_data: expect.objectContaining({
            currency: "eur",
            product_data: { name: "Carregamento de saldo de teste" },
            unit_amount: AMOUNT_CENTS,
          }),
          quantity: 1,
        }],
        mode: "payment",
        metadata: expect.objectContaining({
          userId: USER_ID,
          tipo: "carregamento_saldo",
          expectedAmountCents: String(AMOUNT_CENTS),
        }),
      }),
      { idempotencyKey: expect.stringMatching(/^aldeias-games-checkout-/) },
    );
    expect(mocks.posOperationCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        scope: `wallet:${USER_ID}`,
        key: "f4s2-a5-key-0001",
        statusCode: 202,
      }),
    }));
    expect(mocks.transacaoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: USER_ID,
        valorCents: AMOUNT_CENTS,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        estado: "pendente",
      }),
    }));
    expect(mocks.posOperationUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        statusCode: 201,
        response: expect.objectContaining({
          sessionId: SESSION_ID,
          url: "https://checkout.stripe.test/session",
        }),
      }),
    }));
  });
});
