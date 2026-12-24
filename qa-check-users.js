const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

(async () => {
  const emails = [
    'user-a-p0-13-1797942907964-40kv84@audit.test',
    'admin-a-p0-13-1797942907964-40kv84@audit.test',
    'admin-b-p0-13-1797942907964-40kv84@audit.test',
    'admin@aldeias.pt',
  ];
  for (const email of emails) {
    const u = await p.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        role: true,
        aldeiaId: true,
        emailVerificado: true,
        deletedAt: true,
        deletedReason: true,
      },
    });
    if (!u) {
      console.log(JSON.stringify({ email, found: false }));
      continue;
    }
    const tfa = await p.twoFactorAuth.findUnique({
      where: { userId: u.id },
      select: { enabled: true, secret: true, lastUsedToken: true },
    });
    console.log(JSON.stringify({
      email,
      id: u.id,
      role: u.role,
      aldeiaId: u.aldeiaId,
      emailVerificado: u.emailVerificado,
      deleted: !!u.deletedAt,
      tfa: tfa ? { enabled: tfa.enabled, hasSecret: !!tfa.secret, hasLastUsedToken: !!tfa.lastUsedToken } : null,
    }));
  }
  await p.$disconnect();
})();
