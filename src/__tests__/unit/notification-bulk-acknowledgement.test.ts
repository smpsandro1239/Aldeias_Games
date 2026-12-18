// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getFullUserFromRequest: vi.fn(),
  notificationFindMany: vi.fn(),
  notificationUpdateMany: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: mocks.getFullUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  prisma: { $transaction: mocks.transaction },
}));
vi.mock('@/lib/rbac/checkPermission', () => ({
  requirePermission: vi.fn(),
}));
vi.mock('@/lib/validations', () => ({
  createNotificacaoSchema: { safeParse: vi.fn() },
}));
vi.mock('@/lib/pagination', () => ({
  getPaginationFromRequest: vi.fn(),
  createPaginatedResponse: vi.fn(),
}));

import { PATCH } from '@/app/api/notificacoes/route';

describe('PATCH /api/notificacoes — auditoria de conhecimento de estorno excepcional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFullUserFromRequest.mockResolvedValue({ id: 'seller-1', role: 'vendedor' });
    mocks.notificationFindMany.mockResolvedValue([
      {
        id: 'refund-notification-1',
        tipo: 'alerta',
        titulo: 'Estorno excepcional após resultado',
        dadosAdicionais: {
          estornoId: 'estorno-1',
          participacaoId: 'participation-1',
          actorId: 'super-admin-1',
          aldeiaId: 'aldeia-1',
          reasonCode: 'erro_tecnico_comprovado',
          evidenceReference: 'INC-2026-001',
        },
      },
    ]);
    mocks.notificationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.auditCreate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback: (tx: {
      notificacao: {
        findMany: typeof mocks.notificationFindMany;
        updateMany: typeof mocks.notificationUpdateMany;
      };
      auditLog: { create: typeof mocks.auditCreate };
    }) => unknown) => callback({
      notificacao: {
        findMany: mocks.notificationFindMany,
        updateMany: mocks.notificationUpdateMany,
      },
      auditLog: { create: mocks.auditCreate },
    }));
  });

  it('regista cada estorno excepcional quando o utilizador marca todas as notificações como lidas', async () => {
    const response = await PATCH(new NextRequest('http://localhost/api/notificacoes', {
      method: 'PATCH',
    }));

    expect(response.status).toBe(200);
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'seller-1',
        aldeiaId: 'aldeia-1',
        action: 'EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED',
        resource: 'notificacao',
        resourceId: 'refund-notification-1',
        metadata: expect.objectContaining({
          estornoId: 'estorno-1',
          participacaoId: 'participation-1',
          refundActorId: 'super-admin-1',
          acknowledgementMethod: 'mark_all_read',
        }),
      }),
    });
    expect(mocks.notificationUpdateMany).toHaveBeenCalledTimes(2);
  });

  it('não cria confirmação duplicada se a notificação já tiver sido marcada como lida em concorrência', async () => {
    mocks.notificationUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const response = await PATCH(new NextRequest('http://localhost/api/notificacoes', {
      method: 'PATCH',
    }));

    expect(response.status).toBe(200);
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
});
