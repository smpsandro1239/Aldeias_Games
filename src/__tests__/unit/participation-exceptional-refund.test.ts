// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  transaction: vi.fn(),
  participationFindUnique: vi.fn(),
  participationUpdateMany: vi.fn(),
  gridFindUnique: vi.fn(),
  commissionFindFirst: vi.fn(),
  commissionUpdateMany: vi.fn(),
  commissionFindUnique: vi.fn(),
  commissionCreate: vi.fn(),
  cashboxFindUnique: vi.fn(),
  cashboxUpdateMany: vi.fn(),
  cashboxTransactionFindFirst: vi.fn(),
  cashboxTransactionCreate: vi.fn(),
  userUpdate: vi.fn(),
  sellerFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  auditCreate: vi.fn(),
  notificationCreateMany: vi.fn(),
  exceptionalRefundCreate: vi.fn(),
  exceptionalRefundFindUnique: vi.fn(),
  exceptionalRefundUpdate: vi.fn(),
  exceptionalTransitionCreate: vi.fn(),
  estornar: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: mocks.getFullUserFromRequest }));
vi.mock('@/lib/ledger', () => ({ estornar: mocks.estornar }));
vi.mock('@/lib/db', () => ({ prisma: { $transaction: mocks.transaction, estornoExcepcional: { findUnique: mocks.exceptionalRefundFindUnique } } }));

import { POST } from '@/app/api/participacoes/[id]/estorno-excepcional/route';

const participation = {
  id: 'part-1',
  userId: 'player-1',
  vendedorId: 'seller-1',
  valorPagoCents: 250,
  metodoPagamento: 'dinheiro',
  estadoPagamento: 'concluido',
  grelhaId: null,
  revelado: false,
  dataRevelacao: null,
  resultadoRaspe: null,
  ganhador: false,
  premioEntregue: false,
  jogo: {
    id: 'game-1',
    nome: 'Rifa da Aldeia',
    tipo: 'rifa',
    isFinalizado: true,
    sorteio: { fase: 'revelado', revealedAt: new Date('2026-12-15T12:00:00Z') },
    evento: { aldeiaId: 'aldeia-1' },
  },
};

function makeRequest(body: unknown = {
  reasonCode: 'erro_tecnico_comprovado',
  reasonDetails: 'Falha técnica comprovada no registo da participação.',
  evidenceReference: 'INC-2026-001',
}) {
  return new NextRequest('http://localhost/api/participacoes/part-1/estorno-excepcional', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'Idempotency-Key': 'exception-refund-2026-001',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/participacoes/[id]/estorno-excepcional', () => {
  const tx = {
    participacao: { findUnique: mocks.participationFindUnique, updateMany: mocks.participationUpdateMany },
    grelhaEuromilhoes: { findUnique: mocks.gridFindUnique },
    transacao: {
      findFirst: mocks.commissionFindFirst,
      findUnique: mocks.commissionFindUnique,
      updateMany: mocks.commissionUpdateMany,
      create: mocks.commissionCreate,
    },
    vendedorCashbox: { findUnique: mocks.cashboxFindUnique, updateMany: mocks.cashboxUpdateMany },
    vendedorCashboxTransaction: { findFirst: mocks.cashboxTransactionFindFirst, create: mocks.cashboxTransactionCreate },
    user: { update: mocks.userUpdate, findMany: mocks.userFindMany, findUnique: mocks.sellerFindUnique },
    auditLog: { create: mocks.auditCreate },
    notificacao: { createMany: mocks.notificationCreateMany },
    estornoExcepcional: { create: mocks.exceptionalRefundCreate, findUnique: mocks.exceptionalRefundFindUnique, update: mocks.exceptionalRefundUpdate },
    estornoExcepcionalTransicao: { create: mocks.exceptionalTransitionCreate },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({ id: 'super-admin-1', role: 'super_admin' });
    mocks.participationFindUnique.mockResolvedValue(participation);
    mocks.participationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.gridFindUnique.mockResolvedValue(null);
    mocks.commissionFindFirst.mockResolvedValue({
      id: 'commission-1',
      userId: 'seller-1',
      valorCents: 25,
      estado: 'disponivel',
      referencia: 'COMISSAO:POS:part-1',
      dadosAdicionais: { origem: 'pos' },
    });
    mocks.commissionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.commissionFindUnique.mockResolvedValue(null);
    mocks.commissionCreate.mockResolvedValue({ id: 'commission-compensation-1' });
    mocks.cashboxFindUnique.mockResolvedValue({ id: 'cashbox-1' });
    mocks.cashboxUpdateMany.mockResolvedValue({ count: 1 });
    mocks.cashboxTransactionFindFirst.mockResolvedValue({ id: 'cash-in-1' });
    mocks.cashboxTransactionCreate.mockResolvedValue({ id: 'cash-refund-1' });
    mocks.userUpdate.mockResolvedValue({});
    mocks.sellerFindUnique.mockResolvedValue({ id: 'seller-1', role: 'vendedor', aldeiaId: 'aldeia-1' });
    mocks.userFindMany.mockResolvedValue([{ id: 'seller-1' }, { id: 'seller-2' }, { id: 'aldeia-admin-1' }]);
    mocks.auditCreate.mockResolvedValue({});
    mocks.notificationCreateMany.mockResolvedValue({ count: 4 });
    mocks.exceptionalRefundCreate.mockResolvedValue({ id: 'exceptional-refund-1' });
    mocks.exceptionalRefundFindUnique.mockResolvedValue(null);
    mocks.exceptionalRefundUpdate.mockResolvedValue({});
    mocks.exceptionalTransitionCreate.mockResolvedValue({ id: 'exceptional-transition-1' });
    mocks.estornar.mockResolvedValue({ movimento: { id: 'wallet-refund-1' }, duplicate: false });
    mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it('exige super_admin e bloqueia utilizadores de aldeia', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({ id: 'aldeia-admin-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1' });
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('exige chave de idempotência e motivo/prova rastreáveis', async () => {
    const noKey = new NextRequest('http://localhost/api/participacoes/part-1/estorno-excepcional', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reasonCode: 'erro_tecnico_comprovado', reasonDetails: 'Motivo técnico devidamente comprovado.', evidenceReference: 'INC-1' }),
    });
    const response = await POST(noKey, { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('bloqueia estorno excepcional de raspadinha cujo prémio já foi entregue', async () => {
    mocks.participationFindUnique.mockResolvedValue({
      ...participation,
      revelado: true,
      dataRevelacao: new Date('2026-12-18T09:00:00Z'),
      resultadoRaspe: 'Prémio',
      ganhador: true,
      premioEntregue: true,
      jogo: {
        ...participation.jogo,
        tipo: 'raspadinha',
        isFinalizado: false,
        sorteio: null,
      },
    });

    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'PREMIO_JA_ENTREGUE_SEM_COMPENSACAO' });
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.cashboxUpdateMany).not.toHaveBeenCalled();
    expect(mocks.estornar).not.toHaveBeenCalled();
  });

  it('faz estorno pós-resultado, compensa comissão e notifica vendedores e administradores da aldeia', async () => {
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.participationUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'part-1', estadoPagamento: 'concluido', premioEntregue: false }),
    }));
    expect(body.data).toMatchObject({
      already: false,
      participacaoId: 'part-1',
      refundReference: 'cash-refund-1',
      commissionReversedCents: 25,
      notifiedUsers: 4,
      estornoId: 'exceptional-refund-1',
    });
    expect(mocks.cashboxUpdateMany).toHaveBeenCalledWith({
      where: { id: 'cashbox-1', saldoCents: { gte: 250 } },
      data: { saldoCents: { decrement: 250 } },
    });
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'commission-1', estado: 'disponivel' },
      data: expect.objectContaining({ estado: 'anulada' }),
    }));
    expect(mocks.commissionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'seller-1',
        valorCents: -25,
        tipo: 'comissao',
        tipoMovimento: 'COMPENSACAO',
        estado: 'anulada',
      }),
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 'seller-1' },
      data: { comissaoTotalCents: { decrement: 25 } },
    });
    expect(mocks.exceptionalRefundCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        participacaoId: 'part-1', aldeiaId: 'aldeia-1',
        motivo: 'Falha técnica comprovada no registo da participação.',
        categoria: 'erro_tecnico_comprovado', valor: 250, criadoPorId: 'super-admin-1',
      }),
      select: { id: true },
    });
    expect(mocks.exceptionalTransitionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        estornoId: 'exceptional-refund-1', deEstado: null, paraEstado: 'ABERTA',
        atorId: 'super-admin-1', atorRole: 'super_admin',
      }),
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'PARTICIPATION_EXCEPTIONAL_REFUND_AFTER_RESULT',
        resourceId: 'part-1',
        metadata: expect.objectContaining({ estornoId: 'exceptional-refund-1' }),
      }),
    }));
    expect(mocks.notificationCreateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.arrayContaining([
        expect.objectContaining({ userId: 'seller-1', tipo: 'alerta', dadosAdicionais: expect.objectContaining({ estornoId: 'exceptional-refund-1' }) }),
        expect.objectContaining({ userId: 'seller-2', tipo: 'alerta' }),
        expect.objectContaining({ userId: 'aldeia-admin-1', tipo: 'alerta' }),
        expect.objectContaining({ userId: 'player-1', tipo: 'alerta' }),
      ]),
    }));
  });

  it('recusa estorno se o resultado ainda não estiver finalizado', async () => {
    mocks.participationFindUnique.mockResolvedValue({
      ...participation,
      jogo: { ...participation.jogo, isFinalizado: false, sorteio: { fase: 'pendente', revealedAt: null } },
    });
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(409);
    expect(mocks.cashboxUpdateMany).not.toHaveBeenCalled();
    expect(mocks.notificationCreateMany).not.toHaveBeenCalled();
  });

  it('recusa quando a comissão já foi reservada ou levantada', async () => {
    mocks.commissionFindFirst.mockResolvedValue({
      id: 'commission-1', userId: 'seller-1', valorCents: 25, estado: 'levantada',
      referencia: 'COMISSAO:POS:part-1', dadosAdicionais: {},
    });
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(409);
    expect(mocks.cashboxUpdateMany).not.toHaveBeenCalled();
    expect(mocks.participationUpdateMany).not.toHaveBeenCalled();
  });

  it('não substitui reembolsos Stripe/MB WAY por crédito interno', async () => {
    mocks.participationFindUnique.mockResolvedValue({ ...participation, metodoPagamento: 'stripe' });
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: 'part-1' }) });
    expect(response.status).toBe(409);
    expect(mocks.cashboxUpdateMany).not.toHaveBeenCalled();
    expect(mocks.notificationCreateMany).not.toHaveBeenCalled();
  });
});
