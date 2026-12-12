import type { PrismaClient } from '@prisma/client';

/**
 * Remove fixtures multi-tenant sem deixar relações órfãs.
 * A ordem respeita todas as FKs do schema.prisma (folhas antes das raízes).
 * Toda a limpeza é atómica e limitada aos IDs recebidos e aos seus recursos.
 */
export async function cleanupTenantFixtures(
  prisma: PrismaClient,
  userIds: string[],
  aldeiaIds: string[],
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // RGPD, auditoria, notificações e autenticação: dependências directas de User.
    await tx.consentimento.deleteMany({ where: { userId: { in: userIds } } });
    await tx.direitoEsquecimento.deleteMany({ where: { userId: { in: userIds } } });
    await tx.pedidoEliminacao.deleteMany({
      where: {
        OR: [
          { aldeiaId: { in: aldeiaIds } },
          { requestedById: { in: userIds } },
          { decidedById: { in: userIds } },
        ],
      },
    });
    await tx.alteracaoParticipacao.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { participacao: { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } } },
        ],
      },
    });
    await tx.auditLog.deleteMany({
      where: { OR: [{ userId: { in: userIds } }, { aldeiaId: { in: aldeiaIds } }] },
    });
    await tx.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
    await tx.notificacao.deleteMany({ where: { userId: { in: userIds } } });
    await tx.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
    await tx.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    // Estes modelos guardam userId sem declarar @relation no Prisma schema;
    // limpá-los aqui evita resíduos de autenticação nas fixtures.
    await tx.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
    await tx.passwordReset.deleteMany({ where: { userId: { in: userIds } } });

    // Relações de autorização e gamificação.
    await tx.userBadge.deleteMany({ where: { userId: { in: userIds } } });
    await tx.userLevel.deleteMany({ where: { userId: { in: userIds } } });
    await tx.userPermission.deleteMany({
      where: {
        OR: [{ userId: { in: userIds } }, { aldeiaId: { in: aldeiaIds } }],
      },
    });
    await tx.userAldeiaRole.deleteMany({
      where: {
        OR: [{ userId: { in: userIds } }, { aldeiaId: { in: aldeiaIds } }],
      },
    });
    await tx.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });

    // Actividade financeira e operações que referenciam utilizadores.
    await tx.posOperation.deleteMany({
      where: { scope: { in: userIds.map((id) => `user:${id}`) } },
    });
    await tx.vendedorCashboxTransaction.deleteMany({
      where: { OR: [{ criadoPorId: { in: userIds } }, { cashbox: { userId: { in: userIds } } }] },
    });
    await tx.vaultTransaction.deleteMany({
      where: {
        OR: [
          { criadoPorId: { in: userIds } },
          { aprovadoPorId: { in: userIds } },
          { vault: { aldeiaId: { in: aldeiaIds } } },
        ],
      },
    });
    await tx.pedidoDepositoCofre.deleteMany({
      where: {
        OR: [
          { vendedorId: { in: userIds } },
          { aldeiaId: { in: aldeiaIds } },
          { criadoPorId: { in: userIds } },
          { confirmadoPorId: { in: userIds } },
          { rejeitadoPorId: { in: userIds } },
        ],
      },
    });
    await tx.entregaSaldo.deleteMany({
      where: {
        OR: [
          { vendedorId: { in: userIds } },
          { adminId: { in: userIds } },
          { aldeiaId: { in: aldeiaIds } },
        ],
      },
    });
    await tx.venda.deleteMany({ where: { vendedorId: { in: userIds } } });
    await tx.comissao.deleteMany({ where: { vendedorId: { in: userIds } } });
    await tx.vendedorCashbox.deleteMany({ where: { userId: { in: userIds } } });
    await tx.transacao.deleteMany({ where: { userId: { in: userIds } } });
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

    // Analytics e elementos dependentes de jogos/participações.
    await tx.gameAnalytics.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { aldeiaId: { in: aldeiaIds } },
          { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } },
        ],
      },
    });
    await tx.vencedorSorteio.deleteMany({
      where: { sorteio: { jogo: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] } } },
    });
    await tx.sorteio.deleteMany({
      where: { jogo: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] } },
    });
    await tx.aposta.deleteMany({
      where: { jogo: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] } },
    });
    await tx.numeroVendido.deleteMany({
      where: {
        OR: [
          { participacao: { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } } },
          { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } },
        ],
      },
    });
    await tx.participacao.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { vendedorId: { in: userIds } },
          { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } },
        ],
      },
    });
    await tx.grelhaEuromilhoes.deleteMany({
      where: { jogo: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] } },
    });
    await tx.premio.deleteMany({
      where: {
        OR: [
          { aldeiaId: { in: aldeiaIds } },
          { jogo: { OR: [
            { aldeiaId: { in: aldeiaIds } },
            { evento: { aldeiaId: { in: aldeiaIds } } },
          ] } },
        ],
      },
    });

    // Raízes de jogos e eventos.
    await tx.jogo.deleteMany({
      where: { OR: [
        { aldeiaId: { in: aldeiaIds } },
        { evento: { aldeiaId: { in: aldeiaIds } } },
      ] },
    });
    await tx.evento.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
    await tx.pendingAldeiaChange.deleteMany({
      where: {
        OR: [
          { aldeiaId: { in: aldeiaIds } },
          { requestedById: { in: userIds } },
          { decidedById: { in: userIds } },
        ],
      },
    });

    // Dependências directas de Aldeia/User que não são removidas por cascade.
    await tx.vault.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
  });
}
