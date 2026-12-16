import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `a4-rifa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'A4-Rifa-E2E-only-password-!2026';
const E2E_MFA_SECRET = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({ secret: E2E_MFA_SECRET, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

let aldeia: { id: string };
let admin: { id: string; email: string };
let jogador: { id: string; email: string };
let evento: { id: string };
let jogoId: string | undefined;
let participacaoId: string | undefined;
let participacaoFisicaId: string | undefined;
let adminContext: APIRequestContext;
let jogadorContext: APIRequestContext;

async function waitForFreshTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000);
  await new Promise((resolve) => setTimeout(resolve, remaining + 500));
}

async function loginFixture(email: string, role: string, aldeiaId: string): Promise<APIRequestContext> {
  const login = await playwrightRequest.newContext({ baseURL });
  const response = await login.post('/api/auth/login', { data: { email, password } });
  if (!response.ok()) throw new Error(`Login E2E falhou (${response.status()}): ${await response.text()}`);
  const data = await response.json();
  if (data.requiresMfa) {
    await waitForFreshTotpWindow();
    const verify = await login.post('/api/auth/mfa/challenge/verify', { data: { code: await totp.generate() } });
    if (!verify.ok()) throw new Error(`MFA E2E falhou (${verify.status()}): ${await verify.text()}`);
  }
  const state = await login.storageState();
  const cookie = state.cookies.find((item) => item.name === '__Host-auth-token' || item.name === 'auth-token');
  if (!cookie?.value) throw new Error('Login não emitiu cookie de sessão.');
  const context = await playwrightRequest.newContext({
    baseURL, extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}`, origin: baseURL },
  });
  const sessionResponse = await context.get('/api/auth/session');
  const session = await sessionResponse.json();
  await login.dispose();
  if (!sessionResponse.ok() || session.user?.role !== role || session.user?.aldeiaId !== aldeiaId) {
    await context.dispose();
    throw new Error(`Sessão inesperada: ${JSON.stringify(session)}`);
  }
  return context;
}

async function createRifa(): Promise<string> {
  const response = await adminContext.post('/api/jogos', {
    data: {
      nome: `A4 Rifa ${suffix}`,
      tipo: 'rifa',
      descricao: 'Rifa isolada para auditoria E2E A4.',
      configuracao: {
        numeroInicial: 1, numeroFinal: 10,
        dataSorteio: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        horaSorteio: '20:00', localSorteio: 'Auditoria E2E',
        cashbackPercent: 0,
      },
      preco: 2, stockInicial: 10, limitePorUsuario: 0,
      eventoId: evento.id, estado: 'aberto', modoSorteio: 'app',
      premios: [{
        nome: 'Prémio A4 — conversão monetária',
        descricao: 'Prémio monetário de teste da auditoria Rifa.',
        valorDinheiroAlternativeCents: 10000,
        percentagem: 100, ordem: 0,
      }],
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success).toBe(true);
  expect(body.data.precoCents).toBe(200);
  expect(body.data.premios).toHaveLength(1);
  return body.data.id as string;
}

async function buyNumber(number: number, key: string): Promise<string> {
  if (!jogoId) throw new Error('Rifa ainda não criada.');
  const response = await jogadorContext.post('/api/participacoes', {
    headers: { 'Idempotency-Key': key },
    data: {
      jogoId,
      dadosParticipacao: { numeros: [number] },
      quantidade: 1,
      metodoPagamento: 'saldo',
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success).toBe(true);
  const participation = await prisma.participacao.findFirstOrThrow({
    where: { jogoId, userId: jogador.id },
    orderBy: { createdAt: 'desc' },
  });
  return participation.id;
}

test.describe('Auditoria integrada A4 — Rifa', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeia = await prisma.aldeia.create({
      data: { nome: `A4 Aldeia ${suffix}`, slug: `a4-aldeia-${suffix}` },
    });
    const [createPermission, managePermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — A4 E2E' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — A4 E2E' },
        update: {},
      }),
    ]);
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — A4 E2E' },
      update: {},
    });
    for (const permission of [createPermission, managePermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    [admin, jogador] = await Promise.all([
      prisma.user.create({
        data: {
          email: `a4-admin-${suffix}@audit.test`, password: passwordHash,
          nome: 'A4 Admin', role: 'aldeia_admin', aldeiaId: aldeia.id,
          emailVerificado: true, saldoCents: 0,
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `a4-jogador-${suffix}@audit.test`, password: passwordHash,
          nome: 'A4 Jogador', role: 'user', aldeiaId: aldeia.id,
          emailVerificado: true, saldoCents: 1000,
        },
        select: { id: true, email: true },
      }),
    ]);
    await prisma.userGlobalRole.create({ data: { userId: admin.id, roleId: role.id } });
    await prisma.twoFactorAuth.create({
      data: { userId: admin.id, secret: E2E_MFA_SECRET, enabled: true, lastUsedToken: null },
    });
    evento = await prisma.evento.create({
      data: {
        nome: `A4 Evento ${suffix}`, slug: `a4-evento-${suffix}`,
        descricao: 'Evento isolado para auditoria E2E A4.',
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        estado: 'ativo', publico: true, aldeiaId: aldeia.id,
      },
      select: { id: true },
    });
    [adminContext, jogadorContext] = await Promise.all([
      loginFixture(admin.email, 'aldeia_admin', aldeia.id),
      loginFixture(jogador.email, 'user', aldeia.id),
    ]);
    jogoId = await createRifa();
    participacaoId = await buyNumber(1, `a4-buy-${suffix}`);
    participacaoFisicaId = await buyNumber(2, `a4-physical-buy-${suffix}`);
  });

  test('A4.1 — Admin cria Rifa com intervalo 1–10 e prémio configurado', async () => {
    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId }, include: { premios: true } });
    expect(game.tipo).toBe('rifa');
    expect(game.precoCents).toBe(200);
    // beforeAll compra os números 1 e 2 (A4 base + A4.b): stock inicial = 10, stock actual = 8.
    expect(game.stockAtual).toBe(8);
    expect(game.premios).toHaveLength(1);
    expect(game.hashSorteio).toMatch(/^[a-f0-9]{64}$/i);
    const audit = await prisma.auditLog.findFirst({
      where: { userId: admin.id, action: 'jogo.create', resource: 'jogo', resourceId: jogoId },
    });
    expect(audit).not.toBeNull();
  });

  test('A4.2 — Jogador compra o número 1; saldo, participação e ledger ficam consistentes', async () => {
    const [player, participation, debits, soldNumber, game] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogador.id }, select: { saldoCents: true } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId } }),
      prisma.transacao.findMany({ where: { userId: jogador.id, tipo: 'pagamento_jogo', referencia: { in: [participacaoId, participacaoFisicaId] } } }),
      prisma.numeroVendido.findUnique({ where: { jogoId_numero: { jogoId: jogoId!, numero: 1 } } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoId! } }),
    ]);
    expect(player.saldoCents).toBe(600);
    expect(participation.valorPagoCents).toBe(200);
    expect(participation.estadoPagamento).toBe('concluido');
    expect(JSON.parse(participation.dadosParticipacao)).toEqual({ numero: 1 });
    expect(soldNumber?.participacaoId).toBe(participacaoId);
    expect(debits).toHaveLength(2);
    expect(debits[0].valorCents).toBe(-200);
    expect(game.totalParticipacoes).toBe(2);
    expect(game.stockAtual).toBe(8);
  });

  test('A4.3 — compra duplicada do número 1 devolve 409 sem novo débito', async () => {
    const response = await jogadorContext.post('/api/participacoes', {
      headers: { 'Idempotency-Key': `a4-duplicate-${suffix}` },
      data: { jogoId, dadosParticipacao: { numeros: [1] }, quantidade: 1, metodoPagamento: 'saldo' },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(409);
    expect(body.error).toContain('O número 1 já foi vendido');
    expect(await prisma.participacao.count({ where: { jogoId, userId: jogador.id } })).toBe(2);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogador.id } })).saldoCents).toBe(600);
    // beforeAll já efectuou duas compras válidas (números 1 e 2); a tentativa duplicada não pode acrescentar um terceiro débito.
    expect(await prisma.transacao.count({ where: { userId: jogador.id, tipo: 'pagamento_jogo', referencia: { in: [participacaoId, participacaoFisicaId] } } })).toBe(2);
  });

  test('A4.4 — PATCH commit fecha a Rifa e fixa o hash comprometido', async () => {
    const response = await adminContext.patch('/api/sorteios', { data: { jogoId, action: 'commit' } });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.hash).toMatch(/^[a-f0-9]{64}$/i);
    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId! } });
    expect(game.estado).toBe('fechado');
    expect(game.hashSorteio).toBe(body.hash);
  });

  test('A4.5 — POST reveal finaliza o sorteio e revela a seed', async () => {
    const response = await adminContext.post('/api/sorteios', { data: { jogoId } });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(typeof body.seedRevelada).toBe('string');
    expect(body.seedRevelada.length).toBeGreaterThan(0);
    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId! } });
    expect(game.isFinalizado).toBe(true);
    expect(game.estado).toBe('fechado');
    const participation = await prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId! } });
    expect(typeof participation.ganhador).toBe('boolean');
  });

  test('A4.6 — conversão do prémio vencedor credita saldo, ledger e AuditLog', async () => {
    // O sorteio é real; a fixture altera apenas o indicador de vencedor para
    // exercitar deterministicamente o endpoint de entrega monetária.
    await prisma.participacao.update({ where: { id: participacaoId! }, data: { ganhador: true } });
    const response = await adminContext.post('/api/admin/convert-prize', {
      data: {
        participacaoId, valor: 100,
        observacoes: 'Entrega de prémio monetário E2E A4 — Rifa.',
      },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.novoSaldo).toBe(106);
    const [participation, player, entries] = await Promise.all([
      prisma.participacao.findUniqueOrThrow({ where: { id: participacaoId! } }),
      prisma.user.findUniqueOrThrow({ where: { id: jogador.id } }),
      prisma.transacao.findMany({ where: { userId: jogador.id, tipo: 'premio_dinheiro', referencia: participacaoId } }),
    ]);
    expect(participation.premioEntregue).toBe(true);
    expect(player.saldoCents).toBe(10600);
    expect(entries).toHaveLength(1);
    expect(entries[0].valorCents).toBe(10000);
    const audit = await prisma.auditLog.findFirst({
      where: { userId: admin.id, action: 'premio.convertido', resource: 'participacao', resourceId: participacaoId },
    });
    expect(audit).not.toBeNull();
  });

  test('A4.7 — segunda conversão é rejeitada com 409 e não duplica o crédito', async () => {
    const response = await adminContext.post('/api/admin/convert-prize', {
      data: { participacaoId, valor: 100, observacoes: 'Tentativa duplicada E2E A4.' },
    });
    expect(response.status(), await response.text()).toBe(409);
    expect(await prisma.transacao.count({ where: { userId: jogador.id, tipo: 'premio_dinheiro', referencia: participacaoId } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogador.id } })).saldoCents).toBe(10600);
  });

  test.describe('A4.b físico', () => {
    test.beforeAll(async () => {
      await prisma.participacao.update({ where: { id: participacaoFisicaId! }, data: { ganhador: true, premioEntregue: false } });
      const participation = await prisma.participacao.findUniqueOrThrow({ where: { id: participacaoFisicaId! } });
      expect(participation.ganhador).toBe(true);
      expect(participation.premioEntregue).toBe(false);
    });
    test('A4.b.1 — PUT regista entrega física com sucesso', async () => {
      const response = await adminContext.put(`/api/participacoes/${participacaoFisicaId}`, {
        data: {
          premioEntregue: true,
          metodoEntrega: 'presencial',
          observacoes: 'E2E delivery test',
        },
      });
      const body = await response.json();
      expect(response.status(), JSON.stringify(body)).toBe(200);
      expect(body.success).toBe(true);
      expect(body.data.premioEntregue).toBe(true);
    });
  
    test('A4.b.2 — GET confirma premioEntregue=true', async () => {
      const response = await adminContext.get(`/api/participacoes/${participacaoFisicaId}`);
      const body = await response.json();
      expect(response.status(), JSON.stringify(body)).toBe(200);
      expect(body.data.premioEntregue).toBe(true);
    });
  
    test('A4.b.3 — alteração de participação regista evidência de auditoria', async () => {
      const audit = await prisma.alteracaoParticipacao.findFirst({
        where: {
          participacaoId: participacaoFisicaId,
          userId: admin.id,
          tipoAlteracao: 'entrega_premio',
        },
      });
      expect(audit).not.toBeNull();
      expect(audit?.motivo).toContain('Método: presencial');
      expect(audit?.motivo).toContain('E2E delivery test');
    });
  
    test('A4.b.4 — segunda entrega é rejeitada e mantém idempotência', async () => {
      const response = await adminContext.put(`/api/participacoes/${participacaoFisicaId}`, {
        data: {
          premioEntregue: true,
          metodoEntrega: 'presencial',
          observacoes: 'Tentativa duplicada E2E',
        },
      });
      expect(response.status(), await response.text()).toBe(409);
      const participation = await prisma.participacao.findUniqueOrThrow({
        where: { id: participacaoFisicaId },
      });
      expect(participation.premioEntregue).toBe(true);
      expect(await prisma.alteracaoParticipacao.count({
        where: { participacaoId: participacaoFisicaId, tipoAlteracao: 'entrega_premio' },
      })).toBe(1);
    });
  
    });

  test.afterAll(async () => {
    await Promise.all([adminContext?.dispose(), jogadorContext?.dispose()]);
    if (jogoId) {
      await prisma.vencedorSorteio.deleteMany({ where: { sorteio: { jogoId } } });
      await prisma.sorteio.deleteMany({ where: { jogoId } });
      await prisma.numeroVendido.deleteMany({ where: { jogoId } });
      await prisma.alteracaoParticipacao.deleteMany({ where: { participacaoId: { in: [participacaoId, participacaoFisicaId].filter(Boolean) as string[] } } });
      await prisma.participacao.deleteMany({ where: { jogoId } });
      await prisma.jogo.deleteMany({ where: { id: jogoId } });
    }
    if (evento?.id) await prisma.evento.deleteMany({ where: { id: evento.id } });
    const userIds = [admin?.id, jogador?.id].filter(Boolean) as string[];
    if (userIds.length) {
      await prisma.transacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notificacao.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.twoFactorAuth.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.logAcesso.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { resourceId: jogoId } });
    }
    await prisma.$disconnect();
  });
});
