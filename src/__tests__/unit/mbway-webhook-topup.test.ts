// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  validateWebhookSignature: vi.fn(),
  processWebhookCallback: vi.fn(),
  claimWebhookEvent: vi.fn(),
  completeWebhookEvent: vi.fn(),
  transactionFindFirst: vi.fn(),
  transactionFindMany: vi.fn(),
  participationFindMany: vi.fn(),
  transactionUpdate: vi.fn(),
  transactionUpdateMany: vi.fn(),
  transactionFindUnique: vi.fn(),
  transactionUpdateManyOutside: vi.fn(),
  userUpdate: vi.fn(),
  participationFindFirst: vi.fn(),
  posOperationUpdateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/mbway', () => ({
  validateWebhookSignature: mocks.validateWebhookSignature,
  processWebhookCallback: mocks.processWebhookCallback,
}));
vi.mock('@/lib/webhook-helpers', () => ({
  claimWebhookEvent: mocks.claimWebhookEvent,
  completeWebhookEvent: mocks.completeWebhookEvent,
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    transacao: {
      findFirst: mocks.transactionFindFirst,
      findMany: mocks.transactionFindMany,
      findUnique: mocks.transactionFindUnique,
      updateMany: mocks.transactionUpdateManyOutside,
    },
    participacao: {
      findFirst: mocks.participationFindFirst,
      findMany: mocks.participationFindMany,
    },
    posOperation: { updateMany: mocks.posOperationUpdateMany },
    $transaction: mocks.transaction,
  },
}));

import { POST } from '@/app/api/mbway/webhook/route';

function request(): import('next/server').NextRequest {
  const rawBody = `{
    "transactionId": "mbway-topup-1",
    "reference": "AG-TOPUP-1",
    "status": "completed",
    "amount": 10,
    "phoneNumber": "+351912345678",
    "timestamp": "2026-12-02T00:00:00.000Z"
  }`;
  return {
    text: async () => rawBody,
    headers: new Headers({ 'x-mbway-signature': 'valid-signature' }),
  } as unknown as import('next/server').NextRequest;
}

describe('MB WAY webhook — conclusão de carregamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MBWAY_WEBHOOK_SECRET = 'test-secret';
    mocks.validateWebhookSignature.mockReturnValue(true);
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: 'mbway-topup-1',
      reference: 'AG-TOPUP-1',
      status: 'completed',
    });
    mocks.claimWebhookEvent.mockResolvedValue('lease-test-token');
    mocks.completeWebhookEvent.mockResolvedValue(true);
    mocks.transactionFindMany.mockResolvedValue([]);
    mocks.participationFindMany.mockResolvedValue([]);
    mocks.transactionFindFirst.mockResolvedValue({
      id: 'topup-1',
      userId: 'user-1',
      valorCents: 1000,
      estado: 'pendente',
      dadosAdicionais: { estado: 'pendente', idempotencyScope: 'wallet-mbway:user-1', idempotencyKey: 'topup-key' },
    });
    mocks.participationFindFirst.mockResolvedValue(null);
    mocks.transactionUpdate.mockResolvedValue({});
    mocks.transactionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transactionFindUnique.mockResolvedValue(null);
    mocks.transactionUpdateManyOutside.mockResolvedValue({ count: 1 });
    mocks.userUpdate.mockResolvedValue({});
    mocks.posOperationUpdateMany.mockResolvedValue({ count: 1 });
    const tx = {
      transacao: {
        findFirst: mocks.transactionFindFirst,
        findUnique: mocks.transactionFindUnique,
        updateMany: mocks.transactionUpdateMany,
        update: mocks.transactionUpdate,
      },
      user: { update: mocks.userUpdate },
      posOperation: { updateMany: mocks.posOperationUpdateMany },
    };
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it('marca a transação como concluída e credita o saldo na mesma transação', async () => {
    const response = await POST(request());

    expect(mocks.validateWebhookSignature).toHaveBeenCalledWith(
      expect.stringContaining('    "transactionId": "mbway-topup-1"'),
      'valid-signature',
      'test-secret',
    );
    expect(response.status).toBe(200);
    expect(mocks.transactionUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'topup-1' },
      data: expect.objectContaining({
        estado: 'concluido',
        dadosAdicionais: expect.objectContaining({ estado: 'concluido' }),
      }),
    }));
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { saldoCents: { increment: 1000 } },
    });
    expect(mocks.completeWebhookEvent).toHaveBeenCalledWith(
      'mbway', 'mbway-topup-1:completed', 'lease-test-token', 'completed',
    );
    expect(mocks.posOperationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { scope: 'wallet-mbway:user-1', key: 'topup-key' },
      data: expect.objectContaining({ statusCode: 200, response: expect.objectContaining({ status: 'completed' }) }),
    }));
  });

  it('não deixa callback falhado atrasado reverter carregamento concluído', async () => {
    mocks.processWebhookCallback.mockReturnValue({
      success: true,
      transactionId: 'mbway-topup-1',
      reference: 'AG-TOPUP-1',
      status: 'failed',
    });
    mocks.transactionFindFirst.mockResolvedValue({
      id: 'topup-1',
      userId: 'user-1',
      valorCents: 1000,
      estado: 'concluido',
      dadosAdicionais: { estado: 'concluido', idempotencyScope: 'wallet-mbway:user-1', idempotencyKey: 'topup-key' },
    });
    mocks.transactionUpdateManyOutside.mockResolvedValue({ count: 0 });
    mocks.transactionFindUnique.mockResolvedValue({
      id: 'topup-1',
      estado: 'concluido',
      dadosAdicionais: { estado: 'concluido' },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.transactionUpdateManyOutside).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'topup-1',
        estado: { in: ['pendente', 'processando', 'pendente_confirmacao'] },
      }),
    }));
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
    expect(mocks.posOperationUpdateMany).not.toHaveBeenCalled();
  });

  it('não credita novamente quando outro callback já concluiu a cobrança', async () => {
    mocks.transactionUpdateMany.mockResolvedValue({ count: 0 });
    mocks.transactionFindUnique.mockResolvedValue({
      id: 'topup-1',
      estado: 'concluido',
      dadosAdicionais: { estado: 'concluido' },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });
});
