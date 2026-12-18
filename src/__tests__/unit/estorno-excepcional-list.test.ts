// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findMany: vi.fn(), count: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getFullUserFromRequest: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: { estornoExcepcional: { findMany: mocks.findMany, count: mocks.count } } }));

import { GET } from '@/app/api/estornos-excepcionais/route';

describe('GET listagem paginada de estornos excepcionais', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ id: 'admin-1', role: 'aldeia_admin', aldeiaId: 'village-1' });
    mocks.findMany.mockResolvedValue([{ id: 'refund-1', estado: 'ABERTA' }]);
    mocks.count.mockResolvedValue(1);
  });

  it('devolve items, total e paginação', async () => {
    const response = await GET(new NextRequest('http://localhost/api/estornos-excepcionais?page=2&pageSize=10'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ items: [{ id: 'refund-1' }], total: 1, page: 2, pageSize: 10 });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
  });

  it('aplica filtro por estado', async () => {
    await GET(new NextRequest('http://localhost/api/estornos-excepcionais?estado=ABERTA'));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ estado: 'ABERTA', aldeiaId: 'village-1' }),
    }));
  });

  it('força o filtro aldeiaId do admin e ignora tentativa de consultar outra aldeia', async () => {
    await GET(new NextRequest('http://localhost/api/estornos-excepcionais?aldeiaId=other-village'));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ aldeiaId: 'village-1' }),
    }));
  });

  it('limita vendedor à própria aldeia', async () => {
    mocks.auth.mockResolvedValue({ id: 'seller', role: 'vendedor', aldeiaId: 'village-1' });
    await GET(new NextRequest('http://localhost/api/estornos-excepcionais'));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ aldeiaId: 'village-1' }),
    }));
  });

  it('rejeita utilizador vendedor sem aldeia associada', async () => {
    mocks.auth.mockResolvedValue({ id: 'seller', role: 'vendedor', aldeiaId: null });
    const response = await GET(new NextRequest('http://localhost/api/estornos-excepcionais'));
    expect(response.status).toBe(403);
  });

  it('super_admin pode filtrar por aldeia solicitada', async () => {
    mocks.auth.mockResolvedValue({ id: 'root', role: 'super_admin', aldeiaId: null });
    await GET(new NextRequest('http://localhost/api/estornos-excepcionais?aldeiaId=village-2&ordenarPor=estadoAtualizadoEm'));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { aldeiaId: 'village-2' },
      orderBy: { estadoAtualizadoEm: 'desc' },
    }));
  });
});
