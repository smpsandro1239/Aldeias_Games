import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { loginAs } from './helpers/auth';
import { createHash } from 'crypto';
import { computeCommitHash } from '@/lib/lottery-utils';
import { getLatestFirstNumber } from '@/lib/euromillions-api';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `spec2-b4-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let aldeiaId = '';
let adminId = '';
let playerId = '';
let adminContext: APIRequestContext | undefined;
const userIds: string[] = [];

async function authenticatedAdminContext(): Promise<APIRequestContext> {
  const loginRequest = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  try {
    const { cookie } = await loginAs(loginRequest, `b4-admin-${suffix}@audit.test`, 'Test1234!');
    return await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}`, origin: baseURL },
    });
  } finally {
    await loginRequest.dispose();
  }
}

async function createCommittedGame(tipo: 'poio_da_vaca' | 'rifa') {
  const seed = createHash('sha512').update(`seed-${tipo}-${suffix}`).digest('hex');
  const salt = createHash('sha256').update(`salt-${tipo}-${suffix}`).digest('hex');
  const createdAt = new Date();
  const jogo = await prisma.jogo.create({
    data: {
      nome: `B4 ${tipo} ${suffix}`,
      tipo,
      configuracao: JSON.stringify(tipo === 'poio_da_vaca'
        ? { letras: ['A'], numerosPorLetra: 1 }
        : { numeroInicial: 1, numeroFinal: 1 }),
      dimensoesCampo: tipo === 'poio_da_vaca' ? JSON.stringify({ x: 1, y: 1 }) : null,
      precoCents: 100,
      stockInicial: 1,
      stockAtual: 0,
      estado: 'fechado',
      dataAbertura: new Date(Date.now() - 60_000),
      dataFecho: new Date(),
      eventoId: eventoId,
      aldeiaId,
      modoSorteio: 'app',
      isFinalizado: false,
      seedSorteio: seed,
      hashSorteio: computeCommitHash(seed, salt, 'pending-id', createdAt.toISOString(), null),
    },
    select: { id: true },
  });
  // Recalcular o commitment com o ID real, mantendo o mesmo timestamp e salt.
  const hash = computeCommitHash(seed, salt, jogo.id, createdAt.toISOString(), null);
  await prisma.jogo.update({ where: { id: jogo.id }, data: { hashSorteio: hash } });
  await prisma.sorteio.create({
    data: {
      jogoId: jogo.id,
      seed,
      hash,
      preCommitHash: hash,
      commitSalt: salt,
      clientSeedCommit: null,
      resultado: '',
      fase: 'pendente',
      createdAt,
    },
  });

  const dados = tipo === 'poio_da_vaca'
    ? JSON.stringify({ letra: 'A', numero: 1 })
    : JSON.stringify({ numeros: [1], numero: 1 });
  await prisma.participacao.create({
    data: {
      jogoId: jogo.id,
      userId: playerId,
      dadosParticipacao: dados,
      valorPagoCents: 100,
      metodoPagamento: 'dinheiro',
      estadoPagamento: 'concluido',
      dataPagamento: new Date(),
    },
  });
  return { jogoId: jogo.id };
}

async function createEuroGrid() {
  const official = await getLatestFirstNumber();
  if (!official || official.numero === null || !official.data) {
    test.skip(true, 'B6.6 requer resultado oficial datado da API do Euromilhões.');
    throw new Error('Resultado oficial indisponível.');
  }
  const raw = String(official.data).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}/.test(raw)
    ? new Date(raw)
    : (() => {
        const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(raw);
        return match
          ? new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
          : new Date(Number.NaN);
      })();
  if (Number.isNaN(parsed.getTime())) {
    test.skip(true, `B6.6: API devolveu data oficial não interpretável: ${raw}`);
    throw new Error('Data oficial inválida.');
  }
  const evento = await prisma.evento.create({
    data: {
      nome: `B4 Evento Euromilhões ${suffix}`,
      slug: `b4-euro-${suffix}`,
      dataInicio: new Date(Date.now() - 86_400_000),
      dataFim: new Date(Date.now() + 86_400_000),
      estado: 'ativo',
      aldeiaId,
    },
    select: { id: true },
  });
  const jogo = await prisma.jogo.create({
    data: {
      nome: `B4 Euromilhões ${suffix}`,
      tipo: 'euromilhoes',
      configuracao: JSON.stringify({}),
      precoCents: 100,
      stockInicial: 1,
      stockAtual: 0,
      estado: 'fechado',
      eventoId: evento.id,
      aldeiaId,
      modoSorteio: 'externo',
    },
    select: { id: true },
  });
  jogoIds.push(jogo.id);
  const grelha = await prisma.grelhaEuromilhoes.create({
    data: {
      jogoId: jogo.id,
      numero: 1,
      estado: 'preenchida',
      numerosOcupados: JSON.stringify([official.numero]),
      premioValorCents: 500,
      sorteioData: parsed,
    },
    select: { id: true },
  });
  await prisma.participacao.create({
    data: {
      jogoId: jogo.id,
      grelhaId: grelha.id,
      userId: playerId,
      dadosParticipacao: JSON.stringify({ numero: official.numero }),
      numerosSelecionados: JSON.stringify([official.numero]),
      valorPagoCents: 100,
      metodoPagamento: 'dinheiro',
      estadoPagamento: 'concluido',
      dataPagamento: new Date(),
    },
  });
  return { grelhaId: grelha.id };
}

let eventoId = '';

test.describe('SPEC 2 — Bloco 4: concorrência e invariantes financeiros', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const aldeia = await prisma.aldeia.create({
      data: { nome: `B4 Aldeia ${suffix}`, slug: `b4-${suffix}` },
      select: { id: true },
    });
    aldeiaId = aldeia.id;
    const evento = await prisma.evento.create({
      data: {
        nome: `B4 Evento ${suffix}`,
        slug: `b4-evento-${suffix}`,
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 86_400_000),
        estado: 'ativo',
        aldeiaId,
      },
      select: { id: true },
    });
    eventoId = evento.id;

    const permission = await prisma.permission.upsert({
      where: { key: PermissionKey.MANAGE_ALDEIA },
      create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — SPEC 2 B4' },
      update: {},
    });
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — SPEC 2 B4' },
      update: {},
    });
    const grant = await prisma.rolePermission.findUnique({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
    });
    if (!grant) {
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    }

    const adminEmail = `b4-admin-${suffix}@audit.test`;
    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        password: await bcrypt.hash('Test1234!', 10),
        nome: 'B4 Admin',
        role: 'aldeia_admin',
        aldeiaId,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true },
    });
    adminId = admin.id;
    userIds.push(admin.id);
    await prisma.twoFactorAuth.create({
      data: {
        userId: adminId,
        secret: process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        enabled: true,
        lastUsedToken: null,
      },
    });
    const player = await prisma.user.create({
      data: {
        email: `b4-player-${suffix}@audit.test`,
        password: 'e2e-only',
        nome: 'B4 Player',
        role: 'user',
        aldeiaId,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true },
    });
    playerId = player.id;
    userIds.push(player.id);
    await prisma.userAldeiaRole.create({
      data: { userId: adminId, aldeiaId, roleId: role.id },
    });
    adminContext = await authenticatedAdminContext();
  });

  test.afterAll(async () => {
    await adminContext?.dispose();
    if (userIds.length || aldeiaId) {
      await cleanupTenantFixtures(prisma, userIds, aldeiaId ? [aldeiaId] : []);
    }
    await prisma.$disconnect();
  });

  test('B5.2 — duas confirmações concorrentes creditam uma única vez', async () => {
    const pedido = await prisma.pedidoCarregamento.create({
      data: {
        userId: playerId,
        aldeiaId,
        valorCents: 1000,
        estado: 'pendente',
        metodoPagamento: 'dinheiro',
        pagamentoConfirmado: false,
      },
      select: { id: true },
    });
    const snapshot = async () => ({
      pedido: await prisma.pedidoCarregamento.findUniqueOrThrow({ where: { id: pedido.id } }),
      saldo: await prisma.user.findUniqueOrThrow({ where: { id: playerId }, select: { saldoCents: true } }),
      transacoes: await prisma.transacao.findMany({
        where: { userId: playerId, tipo: 'carregamento_saldo' },
        select: { id: true, valorCents: true, tipo: true, referencia: true },
      }),
    });
    const before = await snapshot();
    const [a, b] = await Promise.all([
      adminContext!.post(`/api/admin/pedidos-carregamento/${pedido.id}/confirmar`),
      adminContext!.post(`/api/admin/pedidos-carregamento/${pedido.id}/confirmar`),
    ]);
    const bodies = await Promise.all([a.json(), b.json()]);
    const after = await snapshot();
    console.log('B5.2 HTTP:', JSON.stringify({
      a: { status: a.status(), body: bodies[0] },
      b: { status: b.status(), body: bodies[1] },
    }));
    console.log('B5.2 BEFORE:', JSON.stringify(before));
    console.log('B5.2 AFTER:', JSON.stringify(after));
    expect([a.status(), b.status()].filter((status) => status >= 200 && status < 300)).toHaveLength(1);
    expect(after.saldo.saldoCents - before.saldo.saldoCents, 'P0 se o saldo for creditado duas vezes').toBe(1000);
    expect(after.transacoes.length - before.transacoes.length, 'P0 se forem criadas duas transações').toBe(1);
    expect(after.pedido.estado).toBe('confirmado');
    expect(after.pedido.pagamentoConfirmado).toBe(true);
  });

  test('B6.2 — dois reveals Poio paralelos produzem um único vencedor', async () => {
    const { jogoId } = await createCommittedGame('poio_da_vaca');
    const jogoAntes = await prisma.jogo.findUniqueOrThrow({
      where: { id: jogoId },
      select: { id: true, estado: true },
    });
    const sorteioAntes = await prisma.sorteio.findUniqueOrThrow({
      where: { jogoId },
      select: { id: true, clientSeedCommit: true, preCommitHash: true, commitSalt: true },
    });
    console.log('B6.2 FIXTURE BEFORE REQUESTS:', JSON.stringify({
      jogoId,
      clientSeedCommit: sorteioAntes.clientSeedCommit,
      preCommitHash: sorteioAntes.preCommitHash,
      commitSalt: sorteioAntes.commitSalt,
      estado: jogoAntes.estado,
      sorteioId: sorteioAntes.id,
    }));
    const [a, b] = await Promise.all([
      adminContext!.post('/api/sorteios', { data: { jogoId }, headers: { 'x-audit-rbac-aldeia-id': aldeiaId } }),
      adminContext!.post('/api/sorteios', { data: { jogoId }, headers: { 'x-audit-rbac-aldeia-id': aldeiaId } }),
    ]);
    const [bodyTextA, bodyTextB] = await Promise.all([a.text(), b.text()]);
    const parseBody = (raw: string) => {
      try { return JSON.parse(raw); } catch { return raw; }
    };
    console.log('B6.2 HTTP RESPONSES:', JSON.stringify({
      chamada1: { status: a.status(), body: parseBody(bodyTextA) },
      chamada2: { status: b.status(), body: parseBody(bodyTextB) },
    }));
    const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    const sorteio = await prisma.sorteio.findUniqueOrThrow({ where: { jogoId } });
    const winners = await prisma.vencedorSorteio.count({ where: { sorteioId: sorteio.id } });
    const winningParticipations = await prisma.participacao.count({ where: { jogoId, ganhador: true } });
    expect([a.status(), b.status()].filter((status) => status === 200)).toHaveLength(1);
    expect(jogo.isFinalizado).toBe(true);
    expect(sorteio.fase).toBe('revelado');
    expect(winners).toBe(1);
    expect(winningParticipations).toBe(1);
  });

  test('B6.4 — dois reveals Rifa paralelos produzem um único vencedor', async () => {
    const { jogoId } = await createCommittedGame('rifa');
    const [a, b] = await Promise.all([
      adminContext!.post('/api/sorteios', { data: { jogoId } }),
      adminContext!.post('/api/sorteios', { data: { jogoId } }),
    ]);
    const jogo = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoId } });
    const sorteio = await prisma.sorteio.findUniqueOrThrow({ where: { jogoId } });
    const winners = await prisma.vencedorSorteio.count({ where: { sorteioId: sorteio.id } });
    const winningParticipations = await prisma.participacao.count({ where: { jogoId, ganhador: true } });
    expect([a.status(), b.status()].filter((status) => status === 200)).toHaveLength(1);
    expect(jogo.isFinalizado).toBe(true);
    expect(sorteio.fase).toBe('revelado');
    expect(winners).toBe(1);
    expect(winningParticipations).toBe(1);
  });

  test('B6.6 — dois sorteios Euromilhões paralelos creditam o prémio uma única vez', async () => {
    const { grelhaId } = await createEuroGrid();
    const saldoAntes = (await prisma.user.findUniqueOrThrow({ where: { id: playerId }, select: { saldoCents: true } })).saldoCents;
    const [a, b] = await Promise.all([
      adminContext!.put(`/api/euromilhoes/grelhas/${grelhaId}/sortear`),
      adminContext!.put(`/api/euromilhoes/grelhas/${grelhaId}/sortear`),
    ]);
    const saldoDepois = (await prisma.user.findUniqueOrThrow({ where: { id: playerId }, select: { saldoCents: true } })).saldoCents;
    const saldoCreditado = saldoDepois - saldoAntes;
    const transactions = await prisma.transacao.count({
      where: { userId: playerId, tipo: 'premio_dinheiro', referencia: { startsWith: 'SORTEIO-' } },
    });
    expect([a.status(), b.status()].filter((status) => status === 200)).toHaveLength(1);
    expect(saldoCreditado, 'P0 se o prémio for creditado duas vezes').toBe(500);
    expect(transactions, 'P0 se forem criadas duas transações de prémio').toBe(1);
  });
});
