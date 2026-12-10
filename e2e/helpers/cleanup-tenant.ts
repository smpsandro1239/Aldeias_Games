import type { PrismaClient } from '@prisma/client';

/**
 * Remove fixtures multi-tenant sem deixar relações órfãs.
 * A ordem respeita as dependências User/Aldeia e toda a operação é atómica.
 */
export async function cleanupTenantFixtures(
  prisma: PrismaClient,
  userIds: string[],
  aldeiaIds: string[],
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.pendingAldeiaChange.deleteMany({
      where: {
        OR: [
          { aldeiaId: { in: aldeiaIds } },
          { requestedById: { in: userIds } },
          { decidedById: { in: userIds } },
        ],
      },
    });
    await tx.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    // O login/MFA E2E cria logs de acesso e refresh tokens associados aos utilizadores.
    await tx.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
    await tx.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await tx.pedidoEliminacao.deleteMany({
      where: { OR: [{ requestedById: { in: userIds } }, { decidedById: { in: userIds } }] },
    });
    await tx.notificacao.deleteMany({ where: { userId: { in: userIds } } });
    await tx.transacao.deleteMany({ where: { userId: { in: userIds } } });
    await tx.participacao.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { vendedorId: { in: userIds } },
          { jogo: { aldeiaId: { in: aldeiaIds } } },
          { jogo: { evento: { aldeiaId: { in: aldeiaIds } } } },
        ],
      },
    });
    // Remover primeiro os filhos dos jogos/aldeias, antes de apagar jogos e eventos.
    await tx.grelhaEuromilhoes.deleteMany({
      where: { jogo: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] } },
    });
    await tx.jogo.deleteMany({
      where: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] },
    });
    await tx.evento.deleteMany({
      where: { aldeiaId: { in: aldeiaIds } },
    });
    await tx.premio.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
    await tx.pedidoCarregamento.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { vendedorId: { in: userIds } },
          { confirmadoPorId: { in: userIds } },
          { autorizadoPorId: { in: userIds } },
        ],
      },
    });
    await tx.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
    await tx.userAldeiaRole.deleteMany({ where: { userId: { in: userIds } } });
    await tx.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
  });
}
