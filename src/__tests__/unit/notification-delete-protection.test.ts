// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  notificationFindUnique: vi.fn(),
  notificationDelete: vi.fn(),
  notificationUpdateMany: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    notificacao: {
      findUnique: mocks.notificationFindUnique,
      delete: mocks.notificationDelete,
      updateMany: mocks.notificationUpdateMany,
    },
    auditLog: {
      create: mocks.auditCreate,
    },
    $transaction: mocks.transaction,
  },
}));

import { DELETE, PUT } from '@/app/api/notificacoes/[id]/route';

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
        estornoId: 'estorno-1',
        participacaoId: 'participation-1',
        actorId: 'super-admin-1',
      },
    });
    mocks.notificationDelete.mockResolvedValue({ id: 'notification-1' });
    mocks.notificationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.auditCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: {
      notificacao: {
        updateMany: typeof mocks.notificationUpdateMany;
        findUnique: typeof mocks.notificationFindUnique;
      };
      auditLog: { create: typeof mocks.auditCreate };
    }) => unknown) => callback({
      notificacao: {
        updateMany: mocks.notificationUpdateMany,
        findUnique: mocks.notificationFindUnique,
      },
      auditLog: { create: mocks.auditCreate },
    }));
  });

  it('regista em AuditLog quem tomou conhecimento do estorno excepcional', async () => {
    const response = await PUT(new NextRequest('http://localhost/api/notificacoes/notification-1', {
      method: 'PUT',
    }), {
      params: Promise.resolve({ id: 'notification-1' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.notificationUpdateMany).toHaveBeenCalledWith({
      where: { id: 'notification-1', userId: 'seller-1', lida: false },
      data: { lida: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'seller-1',
        action: 'EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED',
        resource: 'notificacao',
        resourceId: 'notification-1',
        metadata: expect.objectContaining({
          estornoId: 'estorno-1',
          participacaoId: 'participation-1',
          notificationId: 'notification-1',
          refundActorId: 'super-admin-1',
        }),
      }),
    });
  });

  it('não duplica a confirmação de conhecimento quando a notificação já estava lida', async () => {
    mocks.notificationUpdateMany.mockResolvedValue({ count: 0 });

    const response = await PUT(new NextRequest('http://localhost/api/notificacoes/notification-1', {
      method: 'PUT',
    }), {
      params: Promise.resolve({ id: 'notification-1' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.auditCreate).not.toHaveBeenCalled();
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
