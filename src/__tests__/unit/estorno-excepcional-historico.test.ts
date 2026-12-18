// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), participation: vi.fn(), refunds: vi.fn(), users: vi.fn(),
  transitions: vi.fn(), notifications: vi.fn(), audits: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  participacao: { findUnique: mocks.participation },
  estornoExcepcional: { findMany: mocks.refunds },
  user: { findMany: mocks.users },
  estornoExcepcionalTransicao: { findMany: mocks.transitions },
  notificacao: { findMany: mocks.notifications },
  auditLog: { findMany: mocks.audits },
} }));

import { GET } from '@/app/api/participacoes/[id]/estorno-excepcional/historico/route';

const estorno = {
  id: 'refund-1', participacaoId: 'participation-1', aldeiaId: 'village-1',
  criadoPorId: 'admin-1', responsavelResolucaoId: null, encerradoPorId: null,
  estado: 'ABERTA', criadoEm: new Date('2026-01-01T00:00:00Z'),
};

describe('GET histórico de estorno excepcional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ id: 'seller-1', role: 'vendedor', aldeiaId: 'village-1' });
    mocks.participation.mockResolvedValue({ id: 'participation-1', jogo: { evento: { aldeiaId: 'village-1' } } });
    mocks.refunds.mockResolvedValue([estorno]);
    mocks.users.mockResolvedValue([{ id: 'admin-1', nome: 'Admin', email: 'admin@test.pt', role: 'super_admin' }]);
    mocks.transitions.mockResolvedValue([{ id: 'transition-1', estornoId: 'refund-1', paraEstado: 'ABERTA' }]);
    mocks.notifications.mockResolvedValue([{ id: 'notification-1', dadosAdicionais: { estornoId: 'refund-1' } }]);
    mocks.audits.mockResolvedValue([{ id: 'ack-1', userId: 'seller-1', metadata: { estornoId: 'refund-1' } }]);
  });

  it('devolve estado ABERTA, criador, notificação, ack e transição inicial', async () => {
    const response = await GET(new NextRequest('http://localhost/api/participacoes/participation-1/estorno-excepcional/historico'), {
      params: Promise.resolve({ id: 'participation-1' }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items[0]).toMatchObject({
      estado: 'ABERTA',
      criador: { id: 'admin-1' },
      transicoes: [{ paraEstado: 'ABERTA' }],
      notificacoes: [{ id: 'notification-1' }],
      acks: [{ id: 'ack-1', userId: 'seller-1' }],
    });
  });

  it('devolve todas as transições por ordem cronológica e acks associados', async () => {
    mocks.transitions.mockResolvedValue([
      { id: 't1', estornoId: 'refund-1', createdAt: new Date('2026-01-01') },
      { id: 't2', estornoId: 'refund-1', createdAt: new Date('2026-01-02') },
    ]);
    const response = await GET(new NextRequest('http://localhost/api/participacoes/participation-1/estorno-excepcional/historico'), {
      params: Promise.resolve({ id: 'participation-1' }),
    });
    const body = await response.json();
    expect(body.items[0].transicoes).toHaveLength(2);
    expect(body.items[0].acks).toHaveLength(1);
    expect(mocks.transitions).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: { createdAt: 'asc' },
    }));
  });

  it('devolve 404 quando a participação não existe', async () => {
    mocks.participation.mockResolvedValue(null);
    const response = await GET(new NextRequest('http://localhost/api/participacoes/missing/estorno-excepcional/historico'), {
      params: Promise.resolve({ id: 'missing' }),
    });
    expect(response.status).toBe(404);
  });

  it('devolve 404 quando a participação não tem estorno', async () => {
    mocks.refunds.mockResolvedValue([]);
    const response = await GET(new NextRequest('http://localhost/api/participacoes/participation-1/estorno-excepcional/historico'), {
      params: Promise.resolve({ id: 'participation-1' }),
    });
    expect(response.status).toBe(404);
  });
});
