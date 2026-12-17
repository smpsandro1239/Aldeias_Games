// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  getFullUserFromRequest: vi.fn(),
  requirePermission: vi.fn(),
  transactionFindMany: vi.fn(),
  transactionGroupBy: vi.fn(),
  commissionUpsert: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/rbac/checkPermission', () => ({
  requirePermission: mocks.requirePermission,
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    user: { findUnique: mocks.user },
    transacao: {
      findMany: mocks.transactionFindMany,
      groupBy: mocks.transactionGroupBy,
    },
    comissao: { upsert: mocks.commissionUpsert },
  },
}));

import { GET, POST } from '@/app/api/comissoes/route';

function getRequest(url: string): import('next/server').NextRequest {
  return { url, headers: new Headers() } as unknown as import('next/server').NextRequest;
}
function postRequest(body: unknown): import('next/server').NextRequest {
  return {
    json: async () => body,
    headers: new Headers(),
  } as unknown as import('next/server').NextRequest;
}

describe('/api/comissoes — isolamento multi-aldeia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'seller-1', role: 'vendedor', aldeiaId: 'aldeia-1',
    });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.transactionFindMany.mockResolvedValue([]);
    mocks.transactionGroupBy.mockResolvedValue([]);
    mocks.user.mockResolvedValue({
      id: 'seller-2', role: 'vendedor', aldeiaId: 'aldeia-1', deletedAt: null,
    });
    mocks.commissionUpsert.mockResolvedValue({ id: 'commission-1' });
  });

  it('limita vendedor às próprias transações de comissão e ignora vendedorId do URL', async () => {
    const response = await GET(getRequest(
      'http://localhost:3000/api/comissoes?vendedorId=seller-outro',
    ));

    expect(response.status).toBe(200);
    expect(mocks.transactionFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tipo: 'comissao', userId: 'seller-1' },
    }));
    expect(mocks.transactionGroupBy).toHaveBeenCalledWith({
      by: ['estado'],
      where: { tipo: 'comissao', userId: 'seller-1', valorCents: { gt: 0 } },
      _sum: { valorCents: true },
    });
  });

  it('limita administrador à aldeia da sessão e ao tipo comissao', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1',
    });

    const response = await GET(getRequest(
      'http://localhost:3000/api/comissoes?vendedorId=seller-2',
    ));

    expect(response.status).toBe(200);
    expect(mocks.transactionFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        tipo: 'comissao',
        user: { is: { aldeiaId: 'aldeia-1', role: 'vendedor' } },
        AND: [{ userId: 'seller-2' }],
      },
    }));
    expect(mocks.requirePermission).toHaveBeenCalledWith(
      'admin-1', 'MANAGE_ALDEIA', 'aldeia-1',
    );
  });

  it('bloqueia utilizadores sem papel administrativo ou de vendedor', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'user-1', role: 'user', aldeiaId: null,
    });

    const response = await GET(getRequest('http://localhost:3000/api/comissoes'));

    expect(response.status).toBe(403);
    expect(mocks.transactionFindMany).not.toHaveBeenCalled();
    expect(mocks.transactionGroupBy).not.toHaveBeenCalled();
  });

  it('bloqueia configuração de comissão para vendedor de outra aldeia', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1',
    });
    mocks.user.mockResolvedValue({
      id: 'seller-2', role: 'vendedor', aldeiaId: 'aldeia-2', deletedAt: null,
    });

    const response = await POST(postRequest({
      vendedorId: 'seller-2', percentual: 10,
    }));

    expect(response.status).toBe(403);
    expect(mocks.commissionUpsert).not.toHaveBeenCalled();
  });

  it('aceita comissão de 0% e usa upsert para evitar duplicação por vendedor', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'aldeia-1',
    });

    const response = await POST(postRequest({
      vendedorId: 'seller-2',
      percentual: 0,
      metaVendas: 0,
      bonusMetaCents: 0,
    }));

    expect(response.status).toBe(200);
    expect(mocks.commissionUpsert).toHaveBeenCalledWith({
      where: { vendedorId: 'seller-2' },
      create: {
        vendedorId: 'seller-2',
        percentual: 0,
        metaVendas: 0,
        bonusMetaCents: 0,
        aldeiaId: 'aldeia-1',
      },
      update: {
        percentual: 0,
        metaVendas: 0,
        bonusMetaCents: 0,
        aldeiaId: 'aldeia-1',
      },
    });
  });

  it('rejeita meta e bónus com fracção de cêntimo antes de consultar o vendedor', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'admin-1', role: 'super_admin', aldeiaId: null,
    });

    const response = await POST(postRequest({
      vendedorId: 'seller-2',
      percentual: 10,
      metaVendas: 100.001,
      bonusMetaCents: 1000.1,
    }));

    expect(response.status).toBe(400);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.commissionUpsert).not.toHaveBeenCalled();
  });

  it('rejeita percentagens inválidas antes de consultar o vendedor', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'admin-1', role: 'super_admin', aldeiaId: null,
    });

    const response = await POST(postRequest({
      vendedorId: 'seller-2', percentual: 100,
    }));

    expect(response.status).toBe(400);
    expect(mocks.user).not.toHaveBeenCalled();
  });
});
