// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  initiatePayment: vi.fn(),
  normalizePhoneNumber: vi.fn(),
  cancelPayment: vi.fn(),
  participationFindUnique: vi.fn(),
  gameFindUnique: vi.fn(),
  eventFindUnique: vi.fn(),
  aldeiaFindUnique: vi.fn(),
  participationUpdateMany: vi.fn(),
  transactionCreate: vi.fn(),
  transactionUpdateMany: vi.fn(),
  transactionFindUnique: vi.fn(),
  cancelPaymentReservation: vi.fn(),
  posOperationFindUnique: vi.fn(),
  posOperationCreate: vi.fn(),
  posOperationUpdateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/mbway', () => ({
  initiatePayment: mocks.initiatePayment,
  normalizePhoneNumber: mocks.normalizePhoneNumber,
  cancelPayment: mocks.cancelPayment,
  checkPaymentStatus: vi.fn(),
  generateMbwayReference: () => 'AG-INTERNAL-REF-1',
  isMbwayConfigured: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    jogo: { findUnique: mocks.gameFindUnique },
    evento: { findUnique: mocks.eventFindUnique },
    aldeia: { findUnique: mocks.aldeiaFindUnique },
    participacao: {
      findUnique: mocks.participationFindUnique,
      updateMany: mocks.participationUpdateMany,
    },
    transacao: {
      create: mocks.transactionCreate,
      updateMany: mocks.transactionUpdateMany,
      findUnique: mocks.transactionFindUnique,
    },
    posOperation: {
      findUnique: mocks.posOperationFindUnique,
      create: mocks.posOperationCreate,
      updateMany: mocks.posOperationUpdateMany,
    },
    $transaction: mocks.transaction,
  },
}));
vi.mock('@/lib/stripe-reservations', () => ({
  cancelPaymentReservation: mocks.cancelPaymentReservation,
}));

import { POST } from '@/app/api/pagamentos/mbway/route';

function request(body: unknown, idempotencyKey = 'mbway-topup-key'): import('next/server').NextRequest {
  return {
    json: async () => body,
    headers: new Headers({ 'Idempotency-Key': idempotencyKey }),
  } as unknown as import('next/server').NextRequest;
}

describe('POST /api/pagamentos/mbway — persistência e referência interna', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'user-1',
      role: 'user',
      nome: 'Utilizador',
    });
    mocks.normalizePhoneNumber.mockReturnValue('+351912345678');
    const { isMbwayConfigured } = await import('@/lib/mbway');
    vi.mocked(isMbwayConfigured).mockReturnValue(true);
    mocks.initiatePayment.mockResolvedValue({
      success: true,
      transactionId: 'mbway-transaction-1',
      reference: 'AG-INTERNAL-REF-1',
      status: 'pending',
      message: 'Iniciado',
    });
    mocks.cancelPayment.mockResolvedValue(true);
    mocks.gameFindUnique.mockResolvedValue({ eventoId: 'event-1' });
    mocks.eventFindUnique.mockResolvedValue({ aldeiaId: 'aldeia-1' });
    mocks.aldeiaFindUnique.mockResolvedValue({ tipoPagamento: 'AGREGADOR' });
    mocks.participationFindUnique.mockResolvedValue({
      id: 'participation-1',
      jogoId: 'game-1',
      userId: 'user-1',
      metodoPagamento: 'mbway',
      estadoPagamento: 'pendente',
      referenciaPagamento: null,
      valorPagoCents: 1000,
    });
    mocks.participationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transactionCreate.mockResolvedValue({ id: 'topup-1' });
    mocks.posOperationFindUnique.mockResolvedValue(null);
    mocks.posOperationCreate.mockResolvedValue({ id: 'pos-operation-1' });
    mocks.posOperationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (callback: (tx: any) => unknown) => callback({
      posOperation: { create: mocks.posOperationCreate },
      transacao: { create: mocks.transactionCreate },
    }));
    mocks.transactionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transactionFindUnique.mockResolvedValue({ estado: 'pendente' });
    mocks.cancelPaymentReservation.mockResolvedValue(undefined);
  });

  it('recusa antes de reservar a participação quando o fornecedor não está configurado', async () => {
    const { isMbwayConfigured } = await import('@/lib/mbway');
    vi.mocked(isMbwayConfigured).mockReturnValue(false);

    const response = await POST(request({
      participacaoId: 'participation-1',
      telefone: '912345678',
      valor: 10,
      descricao: 'Participação de teste',
    }));

    expect(response.status).toBe(503);
    expect(mocks.participationFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'participation-1' } }));
    expect(mocks.cancelPaymentReservation).toHaveBeenCalledWith({
      participationId: 'participation-1',
      userId: 'user-1',
      jogoId: 'game-1',
      metodoPagamento: 'mbway',
      reason: 'mbway_not_configured',
    });
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
  });

  it('persiste a intenção antes do fornecedor e associa depois o transactionId', async () => {
    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    }));

    expect(response.status).toBe(200);
    expect(mocks.posOperationCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        scope: 'wallet-mbway:user-1',
        key: 'mbway-topup-key',
        requestHash: expect.any(String),
        statusCode: 202,
        response: expect.objectContaining({ status: 'pending', internalReference: 'AG-INTERNAL-REF-1' }),
      }),
    });
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        tipo: 'carregamento_saldo',
        valorCents: 1000,
        referencia: 'AG-INTERNAL-REF-1',
        estado: 'pendente',
      }),
      select: { id: true },
    });
    expect(mocks.initiatePayment).toHaveBeenCalledWith(
      '+351912345678',
      10,
      'Carregamento de teste',
      expect.stringMatching(/\/api\/mbway\/webhook$/),
      'AG-INTERNAL-REF-1',
    );
    expect(mocks.transactionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: 'topup-1',
        referencia: 'AG-INTERNAL-REF-1',
        estado: 'pendente',
      },
      data: expect.objectContaining({
        referencia: 'mbway-transaction-1',
        dadosAdicionais: expect.objectContaining({
          internalReference: 'AG-INTERNAL-REF-1',
          transactionId: 'mbway-transaction-1',
        }),
      }),
    }));
    expect(mocks.posOperationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ scope: 'wallet-mbway:user-1', key: 'mbway-topup-key' }),
      data: expect.objectContaining({ statusCode: 200, response: expect.objectContaining({ transactionId: 'mbway-transaction-1' }) }),
    }));
    expect(mocks.cancelPayment).not.toHaveBeenCalled();
  });

  it('não marca carregamento como falhado se webhook o concluir durante a resposta do fornecedor', async () => {
    mocks.initiatePayment.mockResolvedValue({ success: false, message: 'Resposta de falha atrasada' });
    mocks.transactionFindUnique
      .mockResolvedValueOnce({ estado: 'pendente' })
      .mockResolvedValueOnce({ estado: 'pendente', dadosAdicionais: { estado: 'pendente' } })
      .mockResolvedValueOnce({ estado: 'concluido' });
    mocks.transactionUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).data.status).toBe('completed');
    expect(mocks.posOperationUpdateMany).not.toHaveBeenCalled();
  });

  it('reutiliza a mesma intenção MB WAY em pedidos repetidos com a mesma chave', async () => {
    const body = {
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    };
    const first = await POST(request(body));
    expect(first.status).toBe(200);

    const operationData = mocks.posOperationCreate.mock.calls[0][0].data;
    mocks.posOperationFindUnique.mockResolvedValue({
      ...operationData,
      response: { transactionId: 'mbway-transaction-1', reference: 'AG-INTERNAL-REF-1', status: 'pending' },
      statusCode: 200,
    });

    const second = await POST(request(body));
    expect(second.status).toBe(200);
    expect((await second.json()).data.transactionId).toBe('mbway-transaction-1');
    expect(mocks.initiatePayment).toHaveBeenCalledTimes(1);
    expect(mocks.transactionCreate).toHaveBeenCalledTimes(1);
  });

  it('rejeita reutilização da chave MB WAY com montante diferente', async () => {
    const body = {
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    };
    await POST(request(body));
    const operationData = mocks.posOperationCreate.mock.calls[0][0].data;
    mocks.posOperationFindUnique.mockResolvedValue({ ...operationData, statusCode: 200, response: { status: 'pending' } });

    const second = await POST(request({ ...body, valor: 20 }));
    expect(second.status).toBe(409);
    expect(mocks.initiatePayment).toHaveBeenCalledTimes(1);
    expect(mocks.transactionCreate).toHaveBeenCalledTimes(1);
  });

  it('exige Idempotency-Key para carregamentos MB WAY', async () => {
    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
    }, ''));
    expect(response.status).toBe(400);
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
  });

  it('não inicia cobrança externa se não conseguir persistir a intenção', async () => {
    mocks.transactionCreate.mockRejectedValue(new Error('database unavailable'));

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    }));

    expect(response.status).toBe(500);
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
    expect(mocks.cancelPayment).not.toHaveBeenCalled();
  });

  it('mantém a reserva pendente quando ocorre timeout de resultado desconhecido', async () => {
    mocks.initiatePayment.mockRejectedValue(new Error('provider timeout'));

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
    }));

    expect(response.status).toBe(202);
    expect((await response.json()).data.reconciliationRequired).toBe(true);
    expect(mocks.transactionCreate).toHaveBeenCalled();
    expect(mocks.transactionUpdateMany).not.toHaveBeenCalled();
    expect(mocks.cancelPaymentReservation).not.toHaveBeenCalled();
  });

  it('mantém a intenção pendente se o fornecedor não devolver transactionId', async () => {
    mocks.initiatePayment.mockResolvedValue({
      success: true,
      reference: 'AG-INTERNAL-REF-1',
      status: 'pending',
    });

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
    }));

    expect(response.status).toBe(202);
    expect((await response.json()).data.reconciliationRequired).toBe(true);
    expect(mocks.transactionCreate).toHaveBeenCalled();
    expect(mocks.transactionUpdateMany).not.toHaveBeenCalled();
  });

  it('persiste referência interna na participação antes de iniciar MB WAY', async () => {
    const response = await POST(request({
      participacaoId: 'participation-1',
      telefone: '912345678',
      valor: 10,
      descricao: 'Participação de teste',
    }));

    expect(response.status).toBe(200);
    expect(mocks.participationUpdateMany).toHaveBeenNthCalledWith(1, {
      where: {
        id: 'participation-1',
        userId: 'user-1',
        metodoPagamento: 'mbway',
        estadoPagamento: 'pendente',
        referenciaPagamento: null,
      },
      data: {
        referenciaPagamento: 'AG-INTERNAL-REF-1',
        estadoPagamento: 'processando',
      },
    });
    expect(mocks.initiatePayment).toHaveBeenCalledWith(
      '+351912345678',
      10,
      'Participação de teste',
      expect.stringMatching(/\/api\/mbway\/webhook$/),
      'AG-INTERNAL-REF-1',
    );
    expect(mocks.participationUpdateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: 'participation-1',
        userId: 'user-1',
        metodoPagamento: 'mbway',
        referenciaPagamento: 'AG-INTERNAL-REF-1',
        estadoPagamento: 'processando',
      },
      data: { referenciaPagamento: 'mbway-transaction-1' },
    });
  });

  it('liberta a participação se o fornecedor rejeitar a iniciação', async () => {
    mocks.initiatePayment.mockResolvedValue({
      success: false,
      message: 'Rejeitado pelo fornecedor',
    });

    const response = await POST(request({
      participacaoId: 'participation-1',
      telefone: '912345678',
      valor: 10,
      descricao: 'Participação de teste',
    }));

    expect(response.status).toBe(400);
    expect(mocks.cancelPaymentReservation).toHaveBeenCalledWith({
      participationId: 'participation-1',
      userId: 'user-1',
      jogoId: 'game-1',
      metodoPagamento: 'mbway',
      reason: 'mbway_provider_rejected',
    });
  });

  it('mantém a cobrança pendente quando o fornecedor não devolve a referência interna enviada', async () => {
    mocks.initiatePayment.mockResolvedValue({
      success: true,
      transactionId: 'mbway-transaction-1',
      reference: 'PROVIDER-REFERENCE-DIFFERENT',
      status: 'pending',
      message: 'Iniciado',
    });

    const response = await POST(request({
      participacaoId: 'participation-1',
      telefone: '912345678',
      valor: 10,
      descricao: 'Participação de teste',
    }));

    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body.data.reconciliationRequired).toBe(true);
    expect(body.data.transactionId).toBe('mbway-transaction-1');
    expect(mocks.participationUpdateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: { referenciaPagamento: 'AG-INTERNAL-REF-1', estadoPagamento: 'processando' },
    }));
    expect(mocks.participationUpdateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: { referenciaPagamento: 'mbway-transaction-1' },
    }));
    expect(mocks.cancelPaymentReservation).not.toHaveBeenCalled();
  });

  it('não desfaz a participação quando o webhook a conclui antes da resposta do fornecedor', async () => {
    mocks.participationUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mocks.participationFindUnique
      // A rota consulta a participação antes de resolver a aldeia e volta a
      // validá-la antes da reserva; só a leitura após a resposta do fornecedor
      // representa a corrida em que o webhook já concluiu o pagamento.
      .mockResolvedValueOnce({
        id: 'participation-1',
        jogoId: 'game-1',
        userId: 'user-1',
        metodoPagamento: 'mbway',
        estadoPagamento: 'pendente',
        referenciaPagamento: null,
        valorPagoCents: 1000,
      })
      .mockResolvedValueOnce({
        id: 'participation-1',
        jogoId: 'game-1',
        userId: 'user-1',
        metodoPagamento: 'mbway',
        estadoPagamento: 'pendente',
        referenciaPagamento: null,
        valorPagoCents: 1000,
      })
      .mockResolvedValueOnce({
        estadoPagamento: 'concluido',
        referenciaPagamento: 'mbway-transaction-1',
      });

    const response = await POST(request({
      participacaoId: 'participation-1',
      telefone: '912345678',
      valor: 10,
      descricao: 'Participação de teste',
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).data.status).toBe('pending');
    expect(mocks.cancelPayment).not.toHaveBeenCalled();
    expect(mocks.cancelPaymentReservation).not.toHaveBeenCalled();
  });

});
