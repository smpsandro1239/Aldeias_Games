// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  initiatePayment: vi.fn(),
  participacaoFindUnique: vi.fn(),
  getCheckoutSession: vi.fn(),
  createCheckoutSession: vi.fn(),
  checkPaymentStatus: vi.fn(),
  participacaoFindFirst: vi.fn(),
  participacaoUpdate: vi.fn(),
  participacaoUpdateMany: vi.fn(),
  transacaoFindFirst: vi.fn(),
  transacaoCreate: vi.fn(),
  transacaoUpdateMany: vi.fn(),
  posOperationFindUnique: vi.fn(),
  posOperationCreate: vi.fn(),
  posOperationUpdateMany: vi.fn(),
  posOperationUpdate: vi.fn(),
  dbTransaction: vi.fn(),
  participacaoFindMany: vi.fn(),
  eventFindUnique: vi.fn(),
  aldeiaFindUnique: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock('@/lib/stripe', () => ({
  getCheckoutSession: mocks.getCheckoutSession,
  createCheckoutSession: mocks.createCheckoutSession,
  createPaymentIntent: vi.fn(),
}));

vi.mock('@/lib/mbway', () => ({
  checkPaymentStatus: mocks.checkPaymentStatus,
  initiatePayment: mocks.initiatePayment,
  normalizePhoneNumber: (value: string) => value,
}));

vi.mock('@/lib/db', () => ({
  prisma: {
    evento: { findUnique: mocks.eventFindUnique },
    aldeia: { findUnique: mocks.aldeiaFindUnique },
    participacao: {
      findMany: mocks.participacaoFindMany,
      findUnique: mocks.participacaoFindUnique,
      findFirst: mocks.participacaoFindFirst,
      update: mocks.participacaoUpdate,
      updateMany: mocks.participacaoUpdateMany,
    },
    transacao: {
      findFirst: mocks.transacaoFindFirst,
      create: mocks.transacaoCreate,
    },
    posOperation: {
      findUnique: mocks.posOperationFindUnique,
      create: mocks.posOperationCreate,
      updateMany: mocks.posOperationUpdateMany,
      update: mocks.posOperationUpdate,
    },
    $transaction: mocks.dbTransaction,
  },
}));

import { POST as postStripePayment, GET as getStripePayment } from '@/app/api/pagamentos/stripe/route';
import { GET as getMbwayPayment, POST as postMbwayPayment } from '@/app/api/pagamentos/mbway/route';

function request(url: string) {
  return { url } as import('next/server').NextRequest;
}

function postRequest(body: unknown, headers: Record<string, string> = {}) {
  return {
    json: async () => body,
    headers: new Headers(headers),
  } as import('next/server').NextRequest;
}

describe('Payment status endpoints are read-only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.eventFindUnique.mockResolvedValue({ aldeiaId: 'aldeia-1' });
    mocks.aldeiaFindUnique.mockResolvedValue({ tipoPagamento: 'AGREGADOR', stripeAccountId: null });
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'user-1',
      role: 'user',
    });
    mocks.posOperationFindUnique.mockResolvedValue(null);
    mocks.posOperationCreate.mockResolvedValue({});
    mocks.transacaoCreate.mockResolvedValue({ id: 'topup-1' });
    mocks.transacaoUpdateMany.mockResolvedValue({ count: 1 });
    mocks.posOperationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.posOperationUpdate.mockResolvedValue({});
    mocks.dbTransaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      posOperation: {
        create: mocks.posOperationCreate,
        update: mocks.posOperationUpdate,
        updateMany: mocks.posOperationUpdateMany,
        findUnique: mocks.posOperationFindUnique,
      },
      transacao: {
        create: mocks.transacaoCreate,
        updateMany: mocks.transacaoUpdateMany,
      },
    }));
  });

  it('Stripe POST derives the participation type on the server and filters client metadata', async () => {
    mocks.participacaoFindMany.mockResolvedValue([{
      id: 'participacao-1', jogoId: 'jogo-1', valorPagoCents: 1000,
      jogo: { id: 'jogo-1', nome: 'Jogo de teste', eventoId: 'evento-1' },
    }]);
    mocks.createCheckoutSession.mockResolvedValue({
      id: 'cs_new',
      url: 'https://checkout.stripe.test/cs_new',
    });

    const response = await postStripePayment(postRequest({
      valor: 10,
      descricao: 'Participação',
      metadata: {
        jogoId: 'jogo-1',
        paymentOperationId: '123e4567-e89b-12d3-a456-426614174000',
        participante: 'Nome privado',
        participacaoId: 'participacao-de-outro-utilizador',
        tipo: 'carregamento_saldo',
      },
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.sessionId).toBe('cs_new');
    expect(mocks.participacaoUpdate).not.toHaveBeenCalled();
    expect(mocks.createCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      metadata: {
        userId: 'user-1',
        tipo: 'participacao',
        jogoId: 'jogo-1',
        paymentOperationId: '123e4567-e89b-12d3-a456-426614174000',
        quantidade: '1',
        expectedAmountCents: '1000',
      },
      idempotencyKey: 'aldeias-games-checkout-123e4567-e89b-12d3-a456-426614174000',
    }));
  });


  it('Stripe top-up rejects requests without Idempotency-Key before reserving funds', async () => {
    const response = await postStripePayment(postRequest({
      valor: 25,
      descricao: 'Carregamento de saldo',
      metadata: { tipo: 'carregamento_saldo' },
    }));

    expect(response.status).toBe(400);
    expect(mocks.dbTransaction).not.toHaveBeenCalled();
    expect(mocks.posOperationCreate).not.toHaveBeenCalled();
    expect(mocks.transacaoCreate).not.toHaveBeenCalled();
    expect(mocks.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('Stripe top-up reserves an internal ledger transaction before creating an idempotent checkout', async () => {
    mocks.createCheckoutSession.mockResolvedValue({
      id: 'cs_topup_1',
      url: 'https://checkout.stripe.test/cs_topup_1',
    });

    const response = await postStripePayment(postRequest({
      valor: 25,
      descricao: 'Carregamento de saldo',
      metadata: { tipo: 'carregamento_saldo' },
    }, { 'Idempotency-Key': 'wallet-topup-unique-key-1' }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.sessionId).toBe('cs_topup_1');
    expect(mocks.dbTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.posOperationCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        scope: 'wallet:user-1',
        key: 'wallet-topup-unique-key-1',
        response: expect.objectContaining({ paymentOperationId: expect.any(String) }),
      }),
    }));
    expect(mocks.transacaoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'user-1',
        valorCents: 2500,
        tipo: 'carregamento_saldo',
        referencia: expect.any(String),
        metodoPagamento: 'stripe',
        estado: 'pendente',
      }),
    }));
    expect(mocks.createCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        userId: 'user-1',
        tipo: 'carregamento_saldo',
        paymentOperationId: expect.any(String),
        expectedAmountCents: '2500',
      }),
      idempotencyKey: expect.stringContaining('aldeias-games-checkout-'),
    }));
  });

  it('Stripe top-up replays the same checkout response for the same idempotency key', async () => {
    mocks.getCheckoutSession.mockResolvedValue({ status: 'open' });
    mocks.posOperationFindUnique.mockResolvedValue({
      requestHash: createHash('sha256').update(JSON.stringify({ userId: 'user-1', amountCents: 2500, description: 'Carregamento de saldo' })).digest('hex'),
      response: {
        paymentOperationId: '123e4567-e89b-12d3-a456-426614174000',
        sessionId: 'cs_existing_topup',
        url: 'https://checkout.stripe.test/cs_existing_topup',
      },
    });

    const response = await postStripePayment(postRequest({
      valor: 25,
      descricao: 'Carregamento de saldo',
      metadata: { tipo: 'carregamento_saldo' },
    }, { 'Idempotency-Key': 'wallet-topup-unique-key-2' }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.sessionId).toBe('cs_existing_topup');
    expect(mocks.createCheckoutSession).not.toHaveBeenCalled();
    expect(mocks.dbTransaction).not.toHaveBeenCalled();
  });

  it('Stripe top-up replaces a checkout only after Stripe confirms the previous session expired', async () => {
    const previousOperationId = '123e4567-e89b-12d3-a456-426614174000';
    mocks.posOperationFindUnique.mockResolvedValue({
      requestHash: createHash('sha256').update(JSON.stringify({ userId: 'user-1', amountCents: 2500, description: 'Carregamento de saldo' })).digest('hex'),
      response: {
        paymentOperationId: previousOperationId,
        sessionId: 'cs_expired_topup',
        url: 'https://checkout.stripe.test/cs_expired_topup',
      },
    });
    mocks.getCheckoutSession.mockResolvedValue({ status: 'expired' });
    mocks.createCheckoutSession.mockResolvedValue({
      id: 'cs_new_topup',
      url: 'https://checkout.stripe.test/cs_new_topup',
    });

    const response = await postStripePayment(postRequest({
      valor: 25,
      descricao: 'Carregamento de saldo',
      metadata: { tipo: 'carregamento_saldo' },
    }, { 'Idempotency-Key': 'wallet-topup-expired-key' }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.sessionId).toBe('cs_new_topup');
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ referencia: previousOperationId, estado: 'pendente' }),
      data: expect.objectContaining({ estado: 'falhou' }),
    }));
    expect(mocks.transacaoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        referencia: expect.not.stringMatching(previousOperationId),
        estado: 'pendente',
      }),
    }));
    expect(mocks.createCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: expect.not.stringContaining(previousOperationId),
    }));
  });

  it('Stripe POST rejects a client amount that differs from reserved participation totals', async () => {
    mocks.participacaoFindMany.mockResolvedValue([{
      id: 'participacao-1', jogoId: 'jogo-1', valorPagoCents: 1000,
      jogo: { id: 'jogo-1', nome: 'Jogo de teste', eventoId: 'evento-1' },
    }]);

    const response = await postStripePayment(postRequest({
      valor: 0.5,
      descricao: 'Participação',
      metadata: {
        jogoId: 'jogo-1',
        paymentOperationId: '123e4567-e89b-12d3-a456-426614174000',
      },
    }));

    expect(response.status).toBe(400);
    expect(mocks.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('Stripe POST rejects ambiguous metadata instead of creating an unprocessable checkout', async () => {
    const response = await postStripePayment(postRequest({
      valor: 10,
      descricao: 'Pagamento sem finalidade',
      metadata: { participante: 'Nome privado' },
    }));

    expect(response.status).toBe(400);
    expect(mocks.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('Stripe GET reports a paid session without changing participation state', async () => {
    mocks.getCheckoutSession.mockResolvedValue({
      id: 'cs_user_1',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'eur',
      metadata: { userId: 'user-1' },
    });

    const response = await getStripePayment(request(
      'https://example.test/api/pagamentos/stripe?sessionId=cs_user_1'
    ));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.status).toBe('paid');
    expect(body.data.amount).toBe(25);
    expect(mocks.participacaoFindFirst).not.toHaveBeenCalled();
    expect(mocks.participacaoUpdate).not.toHaveBeenCalled();
  });

  it('Stripe GET does not disclose a session owned by another user', async () => {
    mocks.getCheckoutSession.mockResolvedValue({
      id: 'cs_other',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'eur',
      metadata: { userId: 'user-2' },
    });

    const response = await getStripePayment(request(
      'https://example.test/api/pagamentos/stripe?sessionId=cs_other'
    ));

    expect(response.status).toBe(404);
    expect(mocks.participacaoUpdate).not.toHaveBeenCalled();
  });

  it('MB WAY POST rejects a game payment without an internal participation before contacting the provider', async () => {
    const response = await postMbwayPayment(postRequest({
      telefone: '+351912345678',
      valor: 10,
      descricao: 'Participação',
    }));

    expect(response.status).toBe(400);
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
    expect(mocks.participacaoFindUnique).not.toHaveBeenCalled();
  });

  it('MB WAY POST rejects a top-up that also supplies a participation ID', async () => {
    const response = await postMbwayPayment(postRequest({
      telefone: '+351912345678',
      valor: 10,
      descricao: 'Carregamento',
      tipo: 'carregamento_saldo',
      participacaoId: 'participacao-1',
    }));

    expect(response.status).toBe(400);
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
  });

  it('MB WAY GET reports completed status without changing participation or wallet', async () => {
    mocks.participacaoFindFirst.mockResolvedValue({
      id: 'participacao-1',
      userId: 'user-1',
      estadoPagamento: 'processando',
    });
    mocks.transacaoFindFirst.mockResolvedValue(null);
    mocks.checkPaymentStatus.mockResolvedValue({
      transactionId: 'mb-123',
      status: 'completed',
      amount: 25,
    });

    const response = await getMbwayPayment(request(
      'https://example.test/api/pagamentos/mbway?transactionId=mb-123'
    ));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.status).toBe('completed');
    expect(mocks.participacaoUpdateMany).not.toHaveBeenCalled();
  });

  it('MB WAY GET rejects a transaction that does not belong to the user', async () => {
    mocks.participacaoFindFirst.mockResolvedValue(null);
    mocks.transacaoFindFirst.mockResolvedValue(null);

    const response = await getMbwayPayment(request(
      'https://example.test/api/pagamentos/mbway?transactionId=mb-other'
    ));

    expect(response.status).toBe(404);
    expect(mocks.checkPaymentStatus).not.toHaveBeenCalled();
  });

  it('MB WAY GET rejects a reference shared by a participation and a top-up', async () => {
    mocks.participacaoFindFirst.mockResolvedValue({
      id: 'participacao-1',
      userId: 'user-1',
      estadoPagamento: 'processando',
    });
    mocks.transacaoFindFirst.mockResolvedValue({ userId: 'user-1' });

    const response = await getMbwayPayment(request(
      'https://example.test/api/pagamentos/mbway?transactionId=mb-ambiguous'
    ));

    expect(response.status).toBe(404);
    expect(mocks.checkPaymentStatus).not.toHaveBeenCalled();
  });

  it('MB WAY GET rejects a reference split across two different owners', async () => {
    mocks.participacaoFindFirst.mockResolvedValue({
      id: 'participacao-1',
      userId: 'user-1',
      estadoPagamento: 'processando',
    });
    mocks.transacaoFindFirst.mockResolvedValue({ userId: 'user-2' });

    const response = await getMbwayPayment(request(
      'https://example.test/api/pagamentos/mbway?transactionId=mb-split-owner'
    ));

    expect(response.status).toBe(404);
    expect(mocks.checkPaymentStatus).not.toHaveBeenCalled();
  });
});
