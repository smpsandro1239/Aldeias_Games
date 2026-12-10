import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import { SignJWT } from 'jose';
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
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET não configurado para E2E.');
  const token = await new SignJWT({
    userId: adminId,
    email: `b4-admin-${suffix}@audit.test`,
    role: 'aldeia_admin',
    aldeiaId,
    mfaVerified: true,
  }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m')
    .sign(new TextEncoder().encode(secret));
  return playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}`, origin: baseURL },
  });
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

    const admin = await prisma.user.create({
      data: {
        email: `b4-admin-${suffix}@audit.test`,
        password: 'e2e-only',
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
    const [a, b] = await Promise.all([
      adminContext!.post(`/api/admin/pedidos-carregamento/${pedido.id}/confirmar`),
      adminContext!.post(`/api/admin/pedidos-carregamento/${pedido.id}/confirmar`),
    ]);
    const saldo = (await prisma.user.findUniqueOrThrow({ where: { id: playerId }, select: { saldoCents: true } })).saldoCents;
    const transacoes = await prisma.transacao.count({
      where: { userId: playerId, tipo: 'carregamento_saldo' },
    });
    expect([a.status(), b.status()].filter((status) => status >= 200 && status < 300)).toHaveLength(1);
    expect(saldo, 'P0 se o saldo for creditado duas vezes').toBe(1000);
    expect(transacoes, 'P0 se forem criadas duas transações').toBe(1);
  });

  test('B6.2 — dois reveals Poio paralelos produzem um único vencedor', async () => {
    const { jogoId } = await createCommittedGame('poio_da_vaca');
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
