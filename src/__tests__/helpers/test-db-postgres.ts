import { PrismaClient } from "@prisma/client";

let prismaInstance: PrismaClient | null = null;

export function setupPostgresTestDatabase(): void {
  const url = process.env.DATABASE_URL;
  if (
    !url ||
    (!url.startsWith("postgresql://") && !url.startsWith("postgres://"))
  ) {
    throw new Error(
      "DATABASE_URL must be PostgreSQL. Got: " +
        (url?.slice(0, 20) ?? "undefined")
    );
  }
  // The workflow provisions PostgreSQL and applies migrations before tests.
  // Never create, reset, or truncate a shared database here.
}

export async function getPostgresPrisma(): Promise<PrismaClient> {
  if (prismaInstance) return prismaInstance;
  prismaInstance = new PrismaClient();
  return prismaInstance;
}

/**
 * Removes records owned by one test prefix, in foreign-key-safe order.
 * Tests must include this prefix in their own reference/slug/email fields.
 * This intentionally avoids global truncation and transactions.
 */
export async function cleanupTestData(prefix: string): Promise<void> {
  if (!prefix.trim()) {
    throw new Error("cleanupTestData requires a non-empty test prefix");
  }

  const prisma = await getPostgresPrisma();

  const users = await prisma.user.findMany({
    where: { email: { startsWith: prefix } },
    select: { id: true },
  });
  const userIds = users.map(({ id }) => id);

  const aldeias = await prisma.aldeia.findMany({
    where: { slug: { startsWith: prefix } },
    select: { id: true },
  });
  const aldeiaIds = aldeias.map(({ id }) => id);

  const roles = await prisma.role.findMany({
    where: { name: { startsWith: prefix } },
    select: { id: true },
  });
  const roleIds = roles.map(({ id }) => id);
  const permissions = await prisma.permission.findMany({
    where: { key: { startsWith: prefix } },
    select: { id: true },
  });
  const permissionIds = permissions.map(({ id }) => id);
  if (userIds.length > 0) {
    await prisma.userAldeiaRole.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
  }
  if (roleIds.length > 0) {
    await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
    await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  }
  if (permissionIds.length > 0) {
    await prisma.rolePermission.deleteMany({ where: { permissionId: { in: permissionIds } } });
    await prisma.permission.deleteMany({ where: { id: { in: permissionIds } } });
  }

  if (aldeiaIds.length > 0) {
    await prisma.pendingAldeiaChange.deleteMany({
      where: { aldeiaId: { in: aldeiaIds } },
    });
    await prisma.auditLog.deleteMany({
      where: { aldeiaId: { in: aldeiaIds } },
    });
  }

  if (userIds.length > 0) {
    const cashboxes = await prisma.vendedorCashbox.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const cashboxIds = cashboxes.map(({ id }) => id);
    if (cashboxIds.length > 0) {
      await prisma.vendedorCashboxTransaction.deleteMany({
        where: { cashboxId: { in: cashboxIds } },
      });
      await prisma.vendedorCashbox.deleteMany({
        where: { id: { in: cashboxIds } },
      });
    }
  }

  if (aldeiaIds.length > 0) {
    const vaults = await prisma.vault.findMany({
      where: { aldeiaId: { in: aldeiaIds } },
      select: { id: true },
    });
    const vaultIds = vaults.map(({ id }) => id);
    if (vaultIds.length > 0) {
      await prisma.vaultTransaction.deleteMany({
        where: { vaultId: { in: vaultIds } },
      });
      await prisma.vault.deleteMany({ where: { id: { in: vaultIds } } });
    }
  }

  const participacoes = await prisma.participacao.findMany({
    where: {
      OR: [
        { referenciaPagamento: { startsWith: prefix } },
        ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const participacaoIds = participacoes.map(({ id }) => id);

  if (participacaoIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { resourceId: { in: participacaoIds } },
    });
  }

  if (aldeiaIds.length > 0) {
    await prisma.pendingAldeiaChange.deleteMany({ where: { aldeiaId: { in: aldeiaIds } } });
  }

  if (userIds.length > 0) {
    await prisma.passwordReset.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userAldeiaRole.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.direitoEsquecimento.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.passwordReset.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.entregaSaldo.deleteMany({
      where: {
        OR: [
          { vendedorId: { in: userIds } },
          { adminId: { in: userIds } },
        ],
      },
    });
    await prisma.venda.deleteMany({ where: { vendedorId: { in: userIds } } });
    await prisma.pedidoCarregamento.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { vendedorId: { in: userIds } },
          { confirmadoPorId: { in: userIds } },
        ],
      },
    });
    await prisma.participacao.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.transacao.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notificacao.deleteMany({ where: { userId: { in: userIds } } });
  }

  await prisma.participacao.deleteMany({
    where: { referenciaPagamento: { startsWith: prefix } },
  });
  await prisma.transacao.deleteMany({
    where: { referencia: { startsWith: prefix } },
  });
  await prisma.webhookEvent.deleteMany({
    where: { eventId: { startsWith: prefix } },
  });

  if (userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  const eventos = await prisma.evento.findMany({
    where: { aldeia: { slug: { startsWith: prefix } } },
    select: { id: true },
  });
  const eventoIds = eventos.map(({ id }) => id);

  const jogos = await prisma.jogo.findMany({
    where: {
      OR: [
        { aldeia: { slug: { startsWith: prefix } } },
        ...(eventoIds.length > 0 ? [{ eventoId: { in: eventoIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const jogoIds = jogos.map(({ id }) => id);
  if (jogoIds.length > 0) {
    await prisma.grelhaEuromilhoes.deleteMany({ where: { jogoId: { in: jogoIds } } });
    await prisma.jogo.deleteMany({ where: { id: { in: jogoIds } } });
  }
  if (eventoIds.length > 0) {
    await prisma.evento.deleteMany({ where: { id: { in: eventoIds } } });
  }

  await prisma.aldeia.deleteMany({
    where: { slug: { startsWith: prefix } },
  });
}

export async function teardownPostgresTestDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}
