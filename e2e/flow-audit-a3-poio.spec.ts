import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import { SignJWT } from 'jose';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `a3-poio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const contexts: APIRequestContext[] = [];

let aldeiaA: { id: string };
let aldeiaB: { id: string };
let adminA: { id: string; email: string };
let adminB: { id: string; email: string };
let jogadorJ: { id: string; email: string };
let eventoA: { id: string };
let jogoId: string | undefined;
let jogadorContext: APIRequestContext;
let adminAContext: APIRequestContext;
let adminBContext: APIRequestContext;

async function createContext(user: { id: string; email: string; role: string; aldeiaId: string }): Promise<APIRequestContext> {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET não está configurado para A3 E2E.');
  const token = await new SignJWT({
    userId: user.id,
    email: user.email,
    role: user.role,
    aldeiaId: user.aldeiaId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(secret));
  const context = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}`, origin: baseURL },
  });
  contexts.push(context);
  return context;
}

test.describe('A3 — Compra Poio da Vaca com saldo', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({
      data: { nome: `A3 Poio A ${suffix}`, slug: `a3-poio-a-${suffix}` },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `A3 Poio B ${suffix}`, slug: `a3-poio-b-${suffix}` },
    });

    const [createPermission, managePermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — A3 E2E' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — A3 E2E' },
        update: {},
      }),
    ]);
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Administrador de aldeia — A3 E2E' },
      update: {},
    });
    for (const permission of [createPermission, managePermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }

    [adminA, adminB, jogadorJ] = await Promise.all([
      prisma.user.create({
        data: {
          email: `a3-admin-a-${suffix}@audit.test`,
          password: 'jwt-only-e2e',
          nome: 'A3 Admin A',
          role: 'aldeia_admin',
          aldeiaId: aldeiaA.id,
          emailVerificado: true,
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `a3-admin-b-${suffix}@audit.test`,
          password: 'jwt-only-e2e',
          nome: 'A3 Admin B',
          role: 'aldeia_admin',
          aldeiaId: aldeiaB.id,
          emailVerificado: true,
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `a3-jogador-${suffix}@audit.test`,
          password: 'jwt-only-e2e',
          nome: 'A3 Jogador J',
          role: 'user',
          aldeiaId: aldeiaA.id,
          emailVerificado: true,
          saldoCents: 1000,
        },
        select: { id: true, email: true },
      }),
    ]);

    await prisma.userGlobalRole.createMany({
      data: [
        { userId: adminA.id, roleId: role.id },
        { userId: adminB.id, roleId: role.id },
      ],
    });

    eventoA = await prisma.evento.create({
      data: {
        nome: `A3 Evento Poio ${suffix}`,
        slug: `a3-evento-poio-${suffix}`,
        descricao: 'Evento isolado para auditoria E2E A3.',
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        estado: 'ativo',
        publico: true,
        aldeiaId: aldeiaA.id,
      },
      select: { id: true },
    });

    [adminAContext, adminBContext, jogadorContext] = await Promise.all([
      createContext({ ...adminA, role: 'aldeia_admin', aldeiaId: aldeiaA.id }),
      createContext({ ...adminB, role: 'aldeia_admin', aldeiaId: aldeiaB.id }),
      createContext({ ...jogadorJ, role: 'user', aldeiaId: aldeiaA.id }),
    ]);
  });

  test('A3.1 — Admin A cria jogo Poio com preço de 200 cêntimos e prémio', async () => {
    const response = await adminAContext.post('/api/jogos', {
      data: {
        nome: `A3 Poio ${suffix}`,
        tipo: 'poio_da_vaca',
        descricao: 'Jogo de auditoria A3.',
        configuracao: { cashbackPercent: 0 },
        preco: 2,
        custoQuadrado: 2,
        stockInicial: 100,
        limitePorUsuario: 0,
        eventoId: eventoA.id,
        estado: 'aberto',
        modoSorteio: 'app',
        dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
        valorCompraVaca: 100,
        valorPremioVaca: 100,
        premios: [{
          nome: 'Prémio A3 — Vaca',
          descricao: 'Prémio de teste da auditoria A3.',
          valorDinheiroAlternativeCents: 10000,
          percentagem: 100,
          ordem: 0,
        }],
      },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(201);
    expect(body.success).toBe(true);
    jogoId = body.data.id;
    expect(body.data.precoCents).toBe(200);
    expect(body.data.custoQuadradoCents).toBe(200);
    expect(body.data.premios).toHaveLength(1);
    expect(body.data.premios[0].nome).toContain('Prémio A3');

    // logJogoWrite é emitido após a criação; aguardar a escrita assíncrona.
    let auditEntry = null;
    for (let attempt = 0; attempt < 20 && !auditEntry; attempt++) {
      auditEntry = await prisma.auditLog.findFirst({
        where: { userId: adminA.id, action: 'jogo.create', resource: 'jogo', resourceId: jogoId },
      });
      if (!auditEntry) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(auditEntry, 'AuditLog jogo.create não foi encontrado').not.toBeNull();
  });

  test('A3.2 — J compra a casa A1 com saldo: débito de 200 cêntimos', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await jogadorContext.post('/api/participacoes', {
      headers: { 'Idempotency-Key': `a3-poio-buy-${suffix}` },
      data: {
        jogoId,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
        quantidade: 1,
        metodoPagamento: 'saldo',
      },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(201);
    expect(body.success).toBe(true);

    const [player, game, participations, debits] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id }, select: { saldoCents: true } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId }, select: { totalParticipacoes: true, stockAtual: true } }),
      prisma.participacao.findMany({ where: { jogoId, userId: jogadorJ.id } }),
      prisma.transacao.findMany({
        where: { userId: jogadorJ.id, tipo: 'pagamento_jogo', referencia: jogoId },
      }),
    ]);

    expect(player.saldoCents).toBe(800);
    expect(game.totalParticipacoes).toBe(1);
    expect(game.stockAtual).toBe(99);
    expect(participations).toHaveLength(1);
    expect(participations[0].valorPagoCents).toBe(200);
    expect(participations[0].estadoPagamento).toBe('concluido');
    expect(participations[0].metodoPagamento).toBe('saldo');
    const participationData = JSON.parse(participations[0].dadosParticipacao);
    expect(participationData.coordenadas).toEqual([{ letra: 'A', numero: 1 }]);
    expect(debits).toHaveLength(1);
    expect(debits[0].valorCents).toBe(-200);
  });

  test('A3.3 — A casa A1 fica ocupada e uma segunda compra recebe 409', async () => {
    if (!jogoId) throw new Error('A3.1 não criou jogoId.');
    const response = await jogadorContext.post('/api/participacoes', {
      headers: { 'Idempotency-Key': `a3-poio-duplicate-${suffix}` },
      data: {
        jogoId,
        dadosParticipacao: { coordenadas: [{ letra: 'A', numero: 1 }] },
        quantidade: 1,
        metodoPagamento: 'saldo',
      },
    });
    expect(response.status(), await response.text()).toBe(409);
    const [participationCount, game, player] = await Promise.all([
      prisma.participacao.count({ where: { jogoId, userId: jogadorJ.id } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId }, select: { totalParticipacoes: true } }),
      prisma.user.findUniqueOrThrow({ where: { id: jogadorJ.id }, select: { saldoCents: true } }),
    ]);
    expect(participationCount).toBe(1);
    expect(game.totalParticipacoes).toBe(1);
    expect(player.saldoCents).toBe(800);
  });

  test('A3.4 — Admin B não pode criar jogo no evento da aldeia A (403)', async () => {
    const response = await adminBContext.post('/api/jogos', {
      data: {
        nome: `A3 Tentativa B ${suffix}`,
        tipo: 'poio_da_vaca',
        configuracao: { cashbackPercent: 0 },
        preco: 2,
        custoQuadrado: 2,
        stockInicial: 100,
        eventoId: eventoA.id,
        dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
        valorCompraVaca: 100,
        valorPremioVaca: 100,
      },
    });
    expect(response.status(), await response.text()).toBe(403);
  });

  test.afterAll(async () => {
    await Promise.all(contexts.map((context) => context.dispose()));
    if (jogoId) {
      await prisma.participacao.deleteMany({ where: { jogoId } });
      await prisma.auditLog.deleteMany({ where: { resourceId: jogoId } });
      await prisma.jogo.deleteMany({ where: { id: jogoId } });
    }
    if (eventoA?.id) await prisma.evento.deleteMany({ where: { id: eventoA.id } });
    const userIds = [adminA?.id, adminB?.id, jogadorJ?.id].filter(Boolean) as string[];
    if (userIds.length) {
      await prisma.posOperation.deleteMany({ where: { scope: { in: userIds.map((id) => `user:${id}`) } } });
      await prisma.transacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    const aldeiaIds = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (aldeiaIds.length) await prisma.aldeia.deleteMany({ where: { id: { in: aldeiaIds } } });
    await prisma.$disconnect();
  });
});
