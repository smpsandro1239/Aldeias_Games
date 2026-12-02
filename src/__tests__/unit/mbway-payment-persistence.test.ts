// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  initiatePayment: vi.fn(),
  normalizePhoneNumber: vi.fn(),
  cancelPayment: vi.fn(),
  participationFindUnique: vi.fn(),
  transactionCreate: vi.fn(),
  cancelPaymentReservation: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/mbway', () => ({
  initiatePayment: mocks.initiatePayment,
  normalizePhoneNumber: mocks.normalizePhoneNumber,
  cancelPayment: mocks.cancelPayment,
  checkPaymentStatus: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    participacao: { findUnique: mocks.participationFindUnique },
    transacao: { create: mocks.transactionCreate },
  },
}));
vi.mock('@/lib/stripe-reservations', () => ({
  cancelPaymentReservation: mocks.cancelPaymentReservation,
}));

import { POST } from '@/app/api/pagamentos/mbway/route';

function request(body: unknown): import('next/server').NextRequest {
  return {
    json: async () => body,
    headers: new Headers(),
  } as unknown as import('next/server').NextRequest;
}

describe('POST /api/pagamentos/mbway — persistência de carregamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'user-1',
      role: 'user',
      nome: 'Utilizador',
    });
    mocks.normalizePhoneNumber.mockReturnValue('+351912345678');
    mocks.initiatePayment.mockResolvedValue({
      success: true,
      transactionId: 'mbway-transaction-1',
      reference: 'AG-TEST-1',
      status: 'pending',
      message: 'Iniciado',
    });
    mocks.cancelPayment.mockResolvedValue(true);
    mocks.transactionCreate.mockResolvedValue({ id: 'topup-1' });
  });

  it('persiste o carregamento pendente antes de devolver sucesso', async () => {
    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    }));

    expect(response.status).toBe(200);
    expect(mocks.initiatePayment).toHaveBeenCalledWith(
      '+351912345678',
      10,
      'Carregamento de teste',
      expect.stringMatching(/\/api\/mbway\/webhook$/),
    );
    expect(mocks.transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        tipo: 'carregamento_saldo',
        valor: 10,
        referencia: 'mbway-transaction-1',
        estado: 'pendente',
      }),
    });
    expect(mocks.cancelPayment).not.toHaveBeenCalled();
  });

  it('liberta a participação reservada quando o fornecedor rejeita a iniciação MB WAY', async () => {
    mocks.participationFindUnique.mockResolvedValue({
      id: 'participation-1',
      jogoId: 'game-1',
      userId: 'user-1',
      estadoPagamento: 'pendente',
      valorPago: 10,
    });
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

  it.each([5000.01, 0.501, 1000000])(
    'rejeita carregamento MB WAY fora dos limites ou sem precisão de cêntimos (%s)',
    async (valor) => {
      const response = await POST(request({
        tipo: 'carregamento_saldo',
        telefone: '912345678',
        valor,
      }));

      expect(response.status).toBe(400);
      expect(mocks.initiatePayment).not.toHaveBeenCalled();
      expect(mocks.transactionCreate).not.toHaveBeenCalled();
    },
  );

  it('tenta cancelar a cobrança externa se não conseguir persistir o carregamento', async () => {
    mocks.transactionCreate.mockRejectedValue(new Error('database unavailable'));

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
      descricao: 'Carregamento de teste',
    }));

    expect(response.status).toBe(500);
    expect(mocks.cancelPayment).toHaveBeenCalledWith('mbway-transaction-1');
  });

  it('regista a necessidade de reconciliação se o fornecedor não devolver transactionId', async () => {
    mocks.initiatePayment.mockResolvedValue({
      success: true,
      reference: 'AG-TEST-NO-ID',
      status: 'pending',
    });

    const response = await POST(request({
      tipo: 'carregamento_saldo',
      telefone: '912345678',
      valor: 10,
    }));

    expect(response.status).toBe(502);
    expect(mocks.transactionCreate).not.toHaveBeenCalled();
  });
});
