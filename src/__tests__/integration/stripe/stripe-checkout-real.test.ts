// @vitest-environment node
import crypto from "node:crypto";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  cleanupTestData,
  getPostgresPrisma,
  setupPostgresTestDatabase,
  teardownPostgresTestDatabase,
} from "@/__tests__/helpers/test-db-postgres";

const PREFIX = `f4s2-stripe-real-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const AMOUNT_CENTS = 1000;
const mocks = vi.hoisted(() => ({
  user: null as { id: string; role: string; aldeiaId: string | null; nome: string; email: string; telefone: string | null; saldoCents: number } | null,
}));
vi.mock("@/lib/auth", () => ({
  getFullUserFromRequest: vi.fn(async () => mocks.user),
}));

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe.skipIf(process.env.F4_S2_STRIPE_REAL_TESTS !== "1")("F4-S2 — Stripe real test mode B1/B2", () => {
  let prisma!: Awaited<ReturnType<typeof getPostgresPrisma>>;
  let userId = "";
  let checkoutSessionId = "";
  let checkoutUrl = "";
  let paymentOperationId = "";
  let eventPayload = "";
  let eventSignature = "";
  let eventId = "";
  let webhookPOST: (request: NextRequest) => Promise<Response>;

  const stripeSecret = () => {
    const value = process.env.STRIPE_SECRET_KEY;
    if (!value) throw new Error("STRIPE_SECRET_KEY não está disponível no job de teste.");
    return value;
  };
  const webhookSecret = () => {
    const value = process.env.STRIPE_WEBHOOK_SECRET;
    if (!value) throw new Error("STRIPE_WEBHOOK_SECRET não está disponível no job de teste.");
    return value;
  };

  const makeWebhookRequest = (signature: string) =>
    new NextRequest("http://localhost/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": signature, "content-type": "application/json" },
      body: eventPayload,
    });

  beforeAll(async () => {
    // Safety preamble: this must complete before creating any Checkout Session.
    const key = stripeSecret();
    webhookSecret();
    const accountResponse = await fetch("https://api.stripe.com/v1/account", {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!accountResponse.ok) {
      throw new Error(`Não foi possível confirmar o modo da conta Stripe (HTTP ${accountResponse.status}); B1/B2 abortados.`);
    }
    const account = await accountResponse.json() as { livemode?: boolean; id?: string };
    if (account.livemode === true) {
      throw new Error("ABORTADO: Stripe account livemode=true. Nenhuma Checkout Session será criada.");
    }
    if (account.livemode !== false) {
      throw new Error("ABORTADO: a resposta Stripe não confirmou livemode=false.");
    }
    console.info("F4-S2_STRIPE_SAFETY", JSON.stringify({ accountId: account.id, livemode: account.livemode }));

    setupPostgresTestDatabase();
    prisma = await getPostgresPrisma();
    const user = await prisma.user.create({
      data: {
        nome: "F4-S2 Stripe Test",
        email: `${PREFIX}@example.test`,
        password: "not-a-real-password-hash",
        role: "user",
        saldoCents: 0,
      },
      select: { id: true },
    });
    userId = user.id;
    mocks.user = {
      id: userId,
      role: "user",
      aldeiaId: null,
      nome: "F4-S2 Stripe Test",
      email: `${PREFIX}@example.test`,
      telefone: null,
      saldoCents: 0,
    };
    const route = await import("@/app/api/stripe/webhook/route");
    webhookPOST = route.POST;
  });

  afterAll(async () => {
    if (prisma) {
      if (userId) await prisma.posOperation.deleteMany({ where: { scope: `wallet:${userId}` } });
      await cleanupTestData(PREFIX);
    }
    await teardownPostgresTestDatabase();
  });

  it("B1 — cria Checkout Session real em test mode sem completar pagamento", async () => {
    const { POST } = await import("@/app/api/pagamentos/stripe/route");
    const idempotencyKey = `${PREFIX}-checkout-key`;
    const request = new NextRequest("http://localhost/api/pagamentos/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({
        valor: AMOUNT_CENTS / 100,
        descricao: "Carregamento teste F4-S2",
        metadata: { tipo: "carregamento_saldo" },
      }),
    });

    const response = await POST(request);
    const body = await response.json() as { success?: boolean; data?: { sessionId?: string; url?: string } };
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data?.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(body.data?.sessionId).toMatch(/^cs_test_/);

    checkoutSessionId = body.data!.sessionId!;
    checkoutUrl = body.data!.url!;
    const reservation = await prisma.transacao.findFirst({
      where: {
        userId,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        estado: "pendente",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(reservation).toBeTruthy();
    expect(reservation!.valorCents).toBe(AMOUNT_CENTS);
    paymentOperationId = reservation!.referencia!;

    const stripe = new Stripe(stripeSecret());
    const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);
    expect(session.livemode).toBe(false);
    expect(session.status).toBe("open");
    expect(session.payment_status).toBe("unpaid");
    expect(session.metadata?.paymentOperationId).toBe(paymentOperationId);
    expect(session.metadata?.expectedAmountCents).toBe(String(AMOUNT_CENTS));

    // Do not complete checkout; this proves session creation only.
    console.info("F4-S2_B1_EVIDENCE", JSON.stringify({
      status: response.status,
      sessionId: checkoutSessionId,
      url: checkoutUrl,
      livemode: session.livemode,
      paymentStatus: session.payment_status,
      amountTotal: session.amount_total,
      currency: session.currency,
      metadata: session.metadata,
    }));
  });

  it("B2a — assinatura HMAC real válida confirma o carregamento", async () => {
    expect(checkoutSessionId).toMatch(/^cs_test_/);
    const stripe = new Stripe(stripeSecret());
    const actualSession = await stripe.checkout.sessions.retrieve(checkoutSessionId);
    eventId = `${PREFIX}-evt-completed`;
    const event = {
      id: eventId,
      object: "event",
      api_version: "2025-02-24.acacia",
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          ...actualSession,
          object: "checkout.session",
          livemode: false,
          payment_status: "paid",
          amount_total: AMOUNT_CENTS,
          currency: "eur",
          metadata: {
            ...actualSession.metadata,
            userId,
            tipo: "carregamento_saldo",
            paymentOperationId,
            expectedAmountCents: String(AMOUNT_CENTS),
          },
        },
      },
      livemode: false,
      pending_webhooks: 1,
      request: null,
      type: "checkout.session.completed",
    };
    eventPayload = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = crypto
      .createHmac("sha256", webhookSecret())
      .update(`${timestamp}.${eventPayload}`)
      .digest("hex");
    eventSignature = `t=${timestamp},v1=${digest}`;

    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { saldoCents: true } });
    expect(before.saldoCents).toBe(0);
    const response = await webhookPOST(makeWebhookRequest(eventSignature));
    expect(response.status).toBe(200);

    const [user, reservation, ledger, webhookEvent] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { saldoCents: true } }),
      prisma.transacao.findFirst({ where: { userId, tipo: "carregamento_saldo", metodoPagamento: "stripe" } }),
      prisma.transacao.findMany({ where: { userId, tipo: "carregamento_saldo", metodoPagamento: "stripe", referencia: checkoutSessionId, estado: "concluido" } }),
      prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider: "stripe", eventId } } }),
    ]);
    expect(user.saldoCents).toBe(AMOUNT_CENTS);
    expect(reservation?.estado).toBe("concluido");
    expect(reservation?.referencia).toBe(checkoutSessionId);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].valorCents).toBe(AMOUNT_CENTS);
    expect(webhookEvent?.status).toBe("completed");
    console.info("F4-S2_B2A_EVIDENCE", JSON.stringify({
      httpStatus: response.status,
      eventId,
      userId,
      saldoCents: user.saldoCents,
      transactionCount: ledger.length,
      transactionValorCents: ledger[0].valorCents,
      reservationState: reservation?.estado,
      webhookStatus: webhookEvent?.status,
      livemode: event.livemode,
    }));
  });

  it("B2b — assinatura inválida é rejeitada sem efeitos financeiros", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { saldoCents: true } });
    const invalid = `t=${Math.floor(Date.now() / 1000)},v1=invalid`;
    const response = await webhookPOST(makeWebhookRequest(invalid));
    const after = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { saldoCents: true } });
    expect(response.status).toBe(400);
    expect(after.saldoCents).toBe(before.saldoCents);
    expect(await prisma.webhookEvent.count({ where: { provider: "stripe", eventId } })).toBe(1);
    console.info("F4-S2_B2B_EVIDENCE", JSON.stringify({ httpStatus: response.status, saldoUnchanged: after.saldoCents === before.saldoCents }));
  });

  it("B2c — replay do mesmo event.id é idempotente", async () => {
    const response = await webhookPOST(makeWebhookRequest(eventSignature));
    const [user, transactions, events] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { saldoCents: true } }),
      prisma.transacao.count({ where: { userId, tipo: "carregamento_saldo", metodoPagamento: "stripe", referencia: checkoutSessionId, estado: "concluido" } }),
      prisma.webhookEvent.count({ where: { provider: "stripe", eventId } }),
    ]);
    expect(response.status).toBe(200);
    expect(user.saldoCents).toBe(AMOUNT_CENTS);
    expect(transactions).toBe(1);
    expect(events).toBe(1);
    console.info("F4-S2_B2C_EVIDENCE", JSON.stringify({ httpStatus: response.status, saldoCents: user.saldoCents, transactionCount: transactions, eventCount: events }));
  });
});
