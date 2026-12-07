// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));

vi.mock('@/lib/db', () => ({
  prisma: {
    transacao: {
      findMany: mocks.findMany,
      count: mocks.count,
    },
  },
}));

import { GET } from '@/app/api/wallet/carregar/route';

function request(url: string): import('next/server').NextRequest {
  return { url, headers: new Headers() } as unknown as import('next/server').NextRequest;
}

describe('GET /api/wallet/carregar — isolamento multi-aldeia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'seller-1',
      role: 'vendedor',
      aldeiaId: 'aldeia-1',
    });
    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
  });

  it('mantém o filtro de aldeia quando também filtra por evento', async () => {
    const response = await GET(request(
      'http://localhost:3000/api/wallet/carregar?eventoId=evento-outra-aldeia&page=1&limit=50',
    ));

    expect(response.status).toBe(200);
    const where = mocks.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      {
        dadosAdicionais: {
          path: ['aldeiaId'],
          equals: 'aldeia-1',
        },
      },
      {
        dadosAdicionais: {
          path: ['eventoId'],
          equals: 'evento-outra-aldeia',
        },
      },
    ]);
    expect(where.userId).toBeUndefined();
  });

  it('não permite que vendedor sem aldeia use aldeiaId do URL para escolher o âmbito', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'seller-1',
      role: 'vendedor',
      aldeiaId: null,
    });

    const response = await GET(request(
      'http://localhost:3000/api/wallet/carregar?aldeiaId=aldeia-2',
    ));

    expect(response.status).toBe(403);
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it('preserva a propriedade do utilizador normal ao filtrar por evento', async () => {
    mocks.getFullUserFromRequest.mockResolvedValue({
      id: 'user-1',
      role: 'user',
      aldeiaId: 'aldeia-1',
    });

    const response = await GET(request(
      'http://localhost:3000/api/wallet/carregar?eventoId=evento-1',
    ));

    expect(response.status).toBe(200);
    const where = mocks.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe('user-1');
    expect(where.AND).toEqual([
      {
        dadosAdicionais: {
          path: ['eventoId'],
          equals: 'evento-1',
        },
      },
    ]);
  });
  it('converte o valorCents da transacção para euros na resposta da API', async () => {
    mocks.findMany.mockResolvedValue([{
      id: 'transacao-1',
      valorCents: 2500,
      tipo: 'carregamento_saldo',
      userId: 'seller-1',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
    }]);

    const response = await GET(request('http://localhost:3000/api/wallet/carregar'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data[0].valorCents).toBe(2500);
    expect(body.data[0].valor).toBe(25);
  });

});
