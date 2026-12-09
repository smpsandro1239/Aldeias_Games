import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `a5-raspadinha-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'A5-Raspadinha-E2E-only-password-!2026';
const prize = { nome: 'Prémio A5', valorDinheiroAlternativeCents: 500 };
const winningGrid = [
  prize, prize, prize,
  ...Array.from({ length: 6 }, (_, index) => ({ nome: `Sem prémio ${index + 1}`, valorDinheiroAlternativeCents: 0 })),
];

let aldeiaId: string;
let eventoId: string;
let jogoId: string;
let player: { id: string; email: string };
let winningParticipationId: string;
let pendingParticipationId: string;
let playerContext: APIRequestContext;

async function loginPlayer(): Promise<APIRequestContext> {
  const login = await playwrightRequest.newContext({ baseURL });
  const response = await login.post('/api/auth/login', { data: { email: player.email, password } });
  if (!response.ok()) throw new Error(`Login A5 falhou (${response.status()}): ${await response.text()}`);
  const state = await login.storageState();
  const cookie = state.cookies.find((item) => item.name === '__Host-auth-token' || item.name === 'auth-token');
  await login.dispose();
  if (!cookie?.value) throw new Error('Login A5 não emitiu cookie de sessão.');
  return playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: `${cookie.name}=${cookie.value}`, origin: baseURL },
  });
}

async function createParticipation(estadoPagamento: 'concluido' | 'pendente', revelado: boolean): Promise<string> {
  const participation = await prisma.participacao.create({
    data: {
      jogoId,
      userId: player.id,
      emailCliente: player.email,
      nomeCliente: 'Jogador A5',
      valorPagoCents: 100,
      metodoPagamento: estadoPagamento === 'concluido' ? 'saldo' : 'stripe',
      estadoPagamento,
      ganhador: true,
      premioEntregue: false,
      revelado,
      resultadoRaspe: prize.nome,
      seedRaspe: 'a5-e2e-seed',
      hashRaspe: 'a5-e2e-hash',
      dadosParticipacao: JSON.stringify({ grid: winningGrid, hasWin: true, winningPrize: prize }),
    },
    select: { id: true },
  });
  return participation.id;
}

test.describe('Auditoria integrada A5 — Raspadinha', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const aldeia = await prisma.aldeia.create({
      data: { nome: `A5 Aldeia ${suffix}`, slug: `a5-aldeia-${suffix}` },
      select: { id: true },
    });
    aldeiaId = aldeia.id;

    const passwordHash = await bcrypt.hash(password, 10);
    player = await prisma.user.create({
      data: {
        email: `a5-jogador-${suffix}@audit.test`,
        password: passwordHash,
        nome: 'A5 Jogador',
        role: 'user',
        aldeiaId,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });

    const evento = await prisma.evento.create({
      data: {
        nome: `A5 Evento ${suffix}`,
        slug: `a5-evento-${suffix}`,
        descricao: 'Evento isolado para auditoria E2E A5.',
        dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        estado: 'ativo',
        publico: true,
        aldeiaId,
      },
      select: { id: true },
    });
    eventoId = evento.id;

    const jogo = await prisma.jogo.create({
      data: {
        nome: `A5 Raspadinha ${suffix}`,
        tipo: 'raspadinha',
        descricao: 'Raspadinha isolada para auditoria E2E A5.',
        configuracao: JSON.stringify({ premios: [prize], pool: [] }),
        precoCents: 100,
        stockInicial: 5,
        stockAtual: 5,
        estado: 'aberto',
        eventoId,
      },
      select: { id: true },
    });
    jogoId = jogo.id;

    playerContext = await loginPlayer();
    winningParticipationId = await createParticipation('concluido', false);
    pendingParticipationId = await createParticipation('pendente', true);
  });

  test('A5.1 — jogador revela a raspadinha e recebe o grid persistido', async () => {
    const response = await playerContext.post(`/api/participacoes/${winningParticipationId}/revelar`);
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.grid).toHaveLength(9);
    const participation = await prisma.participacao.findUniqueOrThrow({
      where: { id: winningParticipationId },
      select: { revelado: true, dataRevelacao: true },
    });
    expect(participation.revelado).toBe(true);
    expect(participation.dataRevelacao).toBeInstanceOf(Date);
  });

  test('A5.2 — claim-premio credita o prémio na carteira apenas depois da revelação', async () => {
    // Fixture determinística: grid vencedor injectado por Prisma; não controlar crypto.randomInt.
    const response = await playerContext.post(`/api/participacoes/${winningParticipationId}/claim-premio`, {
      data: { claimType: 'carteira' },
    });
    const body = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.prizeName).toBe(prize.nome);

    const [participation, updatedPlayer, entries] = await Promise.all([
      prisma.participacao.findUniqueOrThrow({ where: { id: winningParticipationId } }),
      prisma.user.findUniqueOrThrow({ where: { id: player.id }, select: { saldoCents: true } }),
      prisma.transacao.findMany({ where: { userId: player.id, referencia: winningParticipationId, tipo: 'premio_dinheiro' } }),
    ]);
    expect(participation.premioEntregue).toBe(true);
    // 5,00 € de prémio = 500 cêntimos; o saldo é guardado em cêntimos.
    expect(updatedPlayer.saldoCents).toBe(50000);
    expect(entries).toHaveLength(1);
    expect(entries[0].valorCents).toBe(500);
  });

  test('A5.3 — segunda reclamação não duplica o crédito', async () => {
    const response = await playerContext.post(`/api/participacoes/${winningParticipationId}/claim-premio`, {
      data: { claimType: 'carteira' },
    });
    expect(response.status()).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: player.id } })).saldoCents).toBe(500);
    expect(await prisma.transacao.count({
      where: { userId: player.id, referencia: winningParticipationId, tipo: 'premio_dinheiro' },
    })).toBe(1);
  });

  test('A5.4 — claim-premio bloqueia pagamento pendente mesmo com grid vencedor revelado', async () => {
    const response = await playerContext.post(`/api/participacoes/${pendingParticipationId}/claim-premio`, {
      data: { claimType: 'carteira' },
    });
    expect(response.status(), await response.text()).toBe(409);
    const participation = await prisma.participacao.findUniqueOrThrow({
      where: { id: pendingParticipationId },
      select: { premioEntregue: true },
    });
    expect(participation.premioEntregue).toBe(false);
    expect(await prisma.transacao.count({
      where: { userId: player.id, referencia: pendingParticipationId, tipo: 'premio_dinheiro' },
    })).toBe(0);
  });

  test.afterAll(async () => {
    await playerContext?.dispose();
    if (winningParticipationId || pendingParticipationId) {
      await prisma.alteracaoParticipacao.deleteMany({
        where: { participacaoId: { in: [winningParticipationId, pendingParticipationId].filter(Boolean) as string[] } },
      });
      await prisma.transacao.deleteMany({ where: { referencia: { in: [winningParticipationId, pendingParticipationId].filter(Boolean) as string[] } } });
      await prisma.participacao.deleteMany({ where: { id: { in: [winningParticipationId, pendingParticipationId].filter(Boolean) as string[] } } });
    }
    if (jogoId) await prisma.jogo.deleteMany({ where: { id: jogoId } });
    if (eventoId) await prisma.evento.deleteMany({ where: { id: eventoId } });
    if (player?.id) {
      await prisma.notificacao.deleteMany({ where: { userId: player.id } });
      await prisma.logAcesso.deleteMany({ where: { userId: player.id } });
      await prisma.refreshToken.deleteMany({ where: { userId: player.id } });
      await prisma.userGlobalRole.deleteMany({ where: { userId: player.id } });
      await prisma.userPermission.deleteMany({ where: { userId: player.id } });
      await prisma.auditLog.deleteMany({ where: { userId: player.id } });
      await prisma.user.deleteMany({ where: { id: player.id } });
    }
    if (aldeiaId) await prisma.aldeia.deleteMany({ where: { id: aldeiaId } });
    await prisma.$disconnect();
  });
});
