// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  notificationFindUnique: vi.fn(),
  notificationDelete: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    notificacao: {
      findUnique: mocks.notificationFindUnique,
      delete: mocks.notificationDelete,
    },
  },
}));

import { DELETE } from '@/app/api/notificacoes/[id]/route';

function makeRequest() {
  return new NextRequest('http://localhost/api/notificacoes/notification-1', {
    method: 'DELETE',
  });
}

describe('DELETE /api/notificacoes/[id] — protecção de estornos excepcionais', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({ id: 'seller-1', role: 'vendedor' });
    mocks.notificationFindUnique.mockResolvedValue({
      id: 'notification-1',
      userId: 'seller-1',
      tipo: 'alerta',
      titulo: 'Estorno excepcional após resultado',
      dadosAdicionais: {
        participacaoId: 'participation-1',
        actorId: 'super-admin-1',
      },
    });
    mocks.notificationDelete.mockResolvedValue({ id: 'notification-1' });
  });

  it('bloqueia a eliminação de uma notificação de estorno excepcional', async () => {
    const response = await DELETE(makeRequest(), {
      params: Promise.resolve({ id: 'notification-1' }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: 'NOTIFICACAO_FINANCEIRA_IMUTAVEL',
    });
    expect(mocks.notificationDelete).not.toHaveBeenCalled();
  });

  it('continua a permitir apagar notificações normais do próprio utilizador', async () => {
    mocks.notificationFindUnique.mockResolvedValue({
      id: 'notification-1',
      userId: 'seller-1',
      tipo: 'sistema',
      titulo: 'Actualização da conta',
      dadosAdicionais: null,
    });

    const response = await DELETE(makeRequest(), {
      params: Promise.resolve({ id: 'notification-1' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.notificationDelete).toHaveBeenCalledWith({
      where: { id: 'notification-1' },
    });
  });
});
