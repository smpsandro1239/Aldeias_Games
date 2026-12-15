// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), permission: vi.fn(),
  transaction: vi.fn(),
  transacaoFindUnique: vi.fn(), transacaoFindMany: vi.fn(), transacaoUpdateMany: vi.fn(), transacaoCreate: vi.fn(),
  userFindMany: vi.fn(), auditCreate: vi.fn(), notificationCreate: vi.fn(), notificationCreateMany: vi.fn(),
  cashboxFindUnique: vi.fn(), cashboxUpdateMany: vi.fn(), cashboxTransactionCreate: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: mocks.getUser }));
vi.mock('@/lib/rbac/checkPermission', () => ({ requirePermission: mocks.permission }));
vi.mock('@/lib/db', () => ({
  prisma: {
    $transaction: mocks.transaction,
    transacao: { findUnique: mocks.transacaoFindUnique, findMany: mocks.transacaoFindMany },
  },
}));

import { GET, POST, PATCH } from '@/app/api/comissoes/levantamento/route';

function request(method: 'GET' | 'POST' | 'PATCH', body?: unknown, headers: Record<string, string> = {}) {
  return {
    method,
    headers: new Headers(headers),
    json: async () => body,
  } as unknown as import('next/server').NextRequest;
}

function makeTx() {
  return {
    transacao: {
      findUnique: mocks.transacaoFindUnique,
      findMany: mocks.transacaoFindMany,
      updateMany: mocks.transacaoUpdateMany,
      create: mocks.transacaoCreate,
    },
    user: { findMany: mocks.userFindMany },
    auditLog: { create: mocks.auditCreate },
    notificacao: { create: mocks.notificationCreate, createMany: mocks.notificationCreateMany },
    vendedorCashbox: { findUnique: mocks.cashboxFindUnique, updateMany: mocks.cashboxUpdateMany },
    vendedorCashboxTransaction: { create: mocks.cashboxTransactionCreate },
  };
}

describe('/api/comissoes/levantamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ id: 'seller-1', role: 'vendedor', aldeiaId: 'aldeia-1' });
    mocks.permission.mockResolvedValue(null);
    mocks.transaction.mockImplementation(async (callback: (tx: ReturnType<typeof makeTx>) => unknown) => callback(makeTx()));
    mocks.transacaoFindUnique.mockResolvedValue(null);
    mocks.transacaoFindMany.mockResolvedValue([{ id: 'commission-1', valorCents: 750, referencia: 'COMISSAO:POS:part-1', dadosAdicionais: { origem: 'pos' } }]);
    mocks.transacaoUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transacaoCreate.mockResolvedValue({ id: 'payout-1', valorCents: -750, estado: 'levantamento_pendente' });
    mocks.userFindMany.mockResolvedValue([{ id: 'admin-1' }]);
    mocks.auditCreate.mockResolvedValue({});
    mocks.notificationCreate.mockResolvedValue({});
    mocks.notificationCreateMany.mockResolvedValue({ count: 1 });
    mocks.cashboxFindUnique.mockResolvedValue({ id: 'cashbox-1' });
    mocks.cashboxUpdateMany.mockResolvedValue({ count: 1 });
    mocks.cashboxTransactionCreate.mockResolvedValue({ id: 'cash-tx-1' });
  });

  it('exige uma chave idempotente para o pedido do vendedor', async () => {
    const response = await POST(request('POST'));
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('reserva todas as comissões disponíveis e cria um pedido pendente', async () => {
    const response = await POST(request('POST', undefined, { 'Idempotency-Key': 'commission-payout-20261215-01' }));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.success).toBe(true);
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'commission-1', estado: 'disponivel' }),
      data: expect.objectContaining({ estado: 'levantamento_pendente' }),
    }));
    expect(mocks.transacaoCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: 'seller-1', valorCents: -750, tipo: 'comissao',
        estado: 'levantamento_pendente', clientRequestId: 'levantamento-comissao:commission-payout-20261215-01',
      }),
    }));
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.notificationCreateMany).toHaveBeenCalledTimes(1);
  });

  it('devolve o pedido anterior sem criar um segundo levantamento', async () => {
    mocks.transacaoFindUnique.mockResolvedValue({ id: 'payout-old', valorCents: -750, estado: 'levantamento_pendente' });
    const response = await POST(request('POST', undefined, { 'Idempotency-Key': 'commission-payout-20261215-01' }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.alreadyProcessed).toBe(true);
    expect(mocks.transacaoCreate).not.toHaveBeenCalled();
  });

  it('impede o vendedor de aprovar o próprio levantamento', async () => {
    mocks.getUser.mockResolvedValue({ id: 'seller-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1' });
    mocks.transacaoFindUnique.mockResolvedValue({
      id: 'payout-1', tipo: 'comissao', valorCents: -750, estado: 'levantamento_pendente', userId: 'seller-1',
      user: { id: 'seller-1', role: 'vendedor', aldeiaId: 'aldeia-1' },
      dadosAdicionais: { commissionTransactionIds: ['commission-1'] },
    });
    const response = await PATCH(request('PATCH', { payoutId: 'payout-1', referenciaPagamento: 'TRF-123456', metodoPagamento: 'transferencia' }));
    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('confirma pagamento bancário apenas depois de reconciliar as comissões reservadas', async () => {
    mocks.getUser.mockResolvedValue({ id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1' });
    mocks.transacaoFindUnique.mockResolvedValue({
      id: 'payout-1', tipo: 'comissao', valorCents: -750, estado: 'levantamento_pendente', userId: 'seller-1',
      user: { id: 'seller-1', role: 'vendedor', aldeiaId: 'aldeia-1' },
      dadosAdicionais: { tipoOperacao: 'levantamento_comissao', commissionTransactionIds: ['commission-1'] },
    });
    mocks.transacaoFindMany.mockResolvedValue([{ id: 'commission-1', valorCents: 750, dadosAdicionais: { origem: 'pos' } }]);
    const response = await PATCH(request('PATCH', { payoutId: 'payout-1', referenciaPagamento: 'TRF-2026-001234', metodoPagamento: 'transferencia' }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(mocks.permission).toHaveBeenCalledWith('admin-1', 'MANAGE_ALDEIA', 'aldeia-1');
    expect(mocks.transacaoUpdateMany).toHaveBeenCalledTimes(2);
    expect(mocks.cashboxUpdateMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
  });
});
