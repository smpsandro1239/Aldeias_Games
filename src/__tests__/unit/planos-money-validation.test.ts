// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  requirePermission: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.user,
}));
vi.mock('@/lib/rbac/checkPermission', () => ({
  requirePermission: mocks.requirePermission,
}));
vi.mock('@/lib/db', () => ({
  prisma: { plano: { create: mocks.create } },
}));

import { POST } from '@/app/api/planos/route';

function request(body: unknown): NextRequest {
  return { json: async () => body } as unknown as NextRequest;
}

describe('POST /api/planos — validação monetária', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user.mockResolvedValue({ id: 'admin-1', role: 'super_admin', aldeiaId: null });
    mocks.requirePermission.mockResolvedValue(null);
    mocks.create.mockResolvedValue({ id: 'plano-1', nome: 'Pro', precoMensalCents: 2999 });
  });

  it('rejeita preço mensal com fracção de cêntimo antes de persistir', async () => {
    const response = await POST(request({
      nome: 'Pro',
      precoMensalCents: 29991,
    }));

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('aceita preço mensal exacto ao cêntimo', async () => {
    const response = await POST(request({
      nome: 'Pro',
      precoMensalCents: 2999,
    }));

    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        nome: 'Pro',
        descricao: null,
        precoMensalCents: 2999,
        maxEventos: 10,
        maxJogos: 50,
        maxVendedores: 5,
        maxParticipacoes: 1000,
      },
    });
  });
});
