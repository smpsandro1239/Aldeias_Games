import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = {
  original: {
    id: 'tx-1',
    userId: 'user-1',
    valorCents: 200,
    tipo: 'pagamento_jogo' as const,
    referencia: 'part-1',
  },
  created: null as null | Record<string, unknown>,
  userIncrement: null as null | number,
  existing: null as null | Record<string, unknown>,
};

const tx = {
  transacao: {
    findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      if (where.id === 'tx-1') return state.original;
      if (where.userId_clientRequestId) return state.existing;
      return null;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      state.created = data;
      return { id: 'tx-est', ...data };
    }),
  },
  user: {
    update: vi.fn(async ({ data }: { data: { saldoCents: { increment: number } } }) => {
      state.userIncrement = data.saldoCents.increment;
      return {};
    }),
  },
  auditLog: { create: vi.fn(async () => ({})) },
};

describe('ledger.estornar', () => {
  beforeEach(() => {
    state.created = null;
    state.userIncrement = null;
    state.existing = null;
    vi.clearAllMocks();
  });

  it('cria compensação com movimentoOriginalId e valor invertido', async () => {
    const { estornar } = await import('@/lib/ledger');
    const result = await estornar(tx as never, {
      originalId: 'tx-1',
      motivo: 'teste',
      adminId: 'admin-1',
    });
    expect(result.duplicate).toBe(false);
    expect(state.created?.movimentoOriginalId).toBe('tx-1');
    expect(state.created?.valorCents).toBe(-200);
    expect(state.created?.tipoMovimento).toBe('ESTORNO');
    expect(state.userIncrement).toBe(-200);
  });

  it('é idempotente via clientRequestId', async () => {
    state.existing = { id: 'tx-est-existing', valorCents: -200 };
    const { estornar } = await import('@/lib/ledger');
    const result = await estornar(tx as never, {
      originalId: 'tx-1',
      motivo: 'teste',
    });
    expect(result.duplicate).toBe(true);
    expect(state.created).toBeNull();
  });
});
