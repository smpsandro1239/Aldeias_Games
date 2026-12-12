import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { loginAs } from './helpers/auth';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `vistoria-rifa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'Vistoria-Rifa-E2E-only-!2026';
const mfaSecret = process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

let aldeiaA: { id: string };
let aldeiaB: { id: string };
let adminA: { id: string; email: string };
let adminB: { id: string; email: string };
let jogadorA1: { id: string; email: string };
let jogadorA2: { id: string; email: string };
let jogadorB1: { id: string; email: string };
let jogadorA3: { id: string; email: string } | undefined;
let eventoA: { id: string };
let eventoB: { id: string };
let jogoA: string;
let jogoB: string;
let participacaoA1: string | undefined;
let participacaoA2: string | undefined;
let vencedorId: string | undefined;
let adminAContext: APIRequestContext;
let adminBContext: APIRequestContext;
let jogadorA1Context: APIRequestContext;
let jogadorA2Context: APIRequestContext;
let jogadorB1Context: APIRequestContext;

async function createRifa(context: APIRequestContext, nome: string, eventoId: string): Promise<string> {
  const response = await context.post('/api/jogos', {
    data: {
      nome, tipo: 'rifa_da_vaca', descricao: 'Vistoria vertical F6 — isolamento Rifa.',
      configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
      stockInicial: 10, limitePorUsuario: 0, eventoId, estado: 'aberto',
      modoSorteio: 'app', dimensoesCampo: JSON.stringify({ x: 10, y: 10 }),
      valorCompraVaca: 100, valorPremioVaca: 100,
      premios: [{
        nome: 'Prémio Vistoria Rifa', descricao: 'Prémio monetário E2E.',
        valorDinheiroAlternativeCents: 10000, percentagem: 100, ordem: 0,
      }],
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success, JSON.stringify(body)).toBe(true);
  expect(body.data.precoCents, JSON.stringify(body)).toBe(200);
  return body.data.id as string;
}

async function buy(context: APIRequestContext, jogoId: string, numero: number, key: string) {
  return context.post('/api/participacoes', {
    headers: { 'Idempotency-Key': key },
    data: {
      jogoId, dadosParticipacao: { numeros: [numero] },
      quantidade: 1, metodoPagamento: 'saldo',
    },
  });
}

function bodyText(body: unknown): string {
  return JSON.stringify(body);
}

test.describe('F6 — Vistoria vertical Rifa: isolamento multi-tenant V-R.1 a V-R.9', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({
      data: { nome: `Vistoria Rifa A ${suffix}`, slug: `vistoria-rifa-a-${suffix}` },
      select: { id: true },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `Vistoria Rifa B ${suffix}`, slug: `vistoria-rifa-b-${suffix}` },
      select: { id: true },
    });

    const [createPermission, managePermission, manageUsersPermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — vistoria F6' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — vistoria F6' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_USERS },
        create: { key: PermissionKey.MANAGE_USERS, description: 'Gerir utilizadores — vistoria F6' },
        update: {},
      }),
    ]);
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — vistoria F6' },
      update: {},
    });
    for (const permission of [createPermission, managePermission, manageUsersPermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    [adminA, adminB, jogadorA1, jogadorA2, jogadorB1] = await Promise.all([
      prisma.user.create({ data: {
        email: `vp-admin-a-${suffix}@audit.test`, password: passwordHash, nome: `Admin A ${suffix}`,
        role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-admin-b-${suffix}@audit.test`, password: passwordHash, nome: `Admin B ${suffix}`,
        role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-a1-${suffix}@audit.test`, password: passwordHash, nome: `Jogador A1 ${suffix}`,
        role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-a2-${suffix}@audit.test`, password: passwordHash, nome: `Jogador A2 ${suffix}`,
        role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-b1-${suffix}@audit.test`, password: passwordHash, nome: `Jogador B1 ${suffix}`,
        role: 'user', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
    ]);
    await prisma.userGlobalRole.createMany({
      data: [{ userId: adminA.id, roleId: role.id }, { userId: adminB.id, roleId: role.id }],
    });
    await prisma.twoFactorAuth.createMany({
      data: [adminA, adminB].map((user) => ({
        userId: user.id, secret: mfaSecret, enabled: true, lastUsedToken: null,
      })),
    });

    [eventoA, eventoB] = await Promise.all([
      prisma.evento.create({ data: {
        nome: `Evento Rifa A ${suffix}`, slug: `evento-rifa-a-${suffix}`,
        descricao: 'Evento A — vistoria de isolamento.', dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), estado: 'ativo',
        publico: true, aldeiaId: aldeiaA.id,
      }, select: { id: true } }),
      prisma.evento.create({ data: {
        nome: `Evento Rifa B ${suffix}`, slug: `evento-rifa-b-${suffix}`,
        descricao: 'Evento B — vistoria de isolamento.', dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), estado: 'ativo',
        publico: true, aldeiaId: aldeiaB.id,
      }, select: { id: true } }),
    ]);

    const contexts = await Promise.all([
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }), playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }), playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
    ]);
    [adminAContext, adminBContext, jogadorA1Context, jogadorA2Context, jogadorB1Context] = contexts;
    await Promise.all([
      loginAs(adminAContext, adminA.email, password),
      loginAs(adminBContext, adminB.email, password),
      loginAs(jogadorA1Context, jogadorA1.email, password),
      loginAs(jogadorA2Context, jogadorA2.email, password),
      loginAs(jogadorB1Context, jogadorB1.email, password),
    ]);
  });

  test('V-R.1 — Criação e isolamento admin', async () => {
    jogoA = await createRifa(adminAContext, `Rifa A ${suffix}`, eventoA.id);
    const crossAdmin = await adminBContext.post('/api/jogos', { data: {
      nome: `Tentativa Admin B em A ${suffix}`, tipo: 'rifa_da_vaca',
      configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
      stockInicial: 10, eventoId: eventoA.id,
      
    } });
    const crossAdminBody = await crossAdmin.json();
    expect(crossAdmin.status(), bodyText(crossAdminBody)).toBe(403);

    jogoB = await createRifa(adminBContext, `Rifa B ${suffix}`, eventoB.id);
    const crossEvent = await adminAContext.post('/api/jogos', { data: {
      nome: `Tentativa Admin A em B ${suffix}`, tipo: 'rifa_da_vaca',
      configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
      stockInicial: 10, eventoId: eventoB.id,
      
    } });
    const crossEventBody = await crossEvent.json();
    expect(crossEvent.status(), bodyText(crossEventBody)).toBe(403);

    const eventsResponse = await adminAContext.get('/api/eventos');
    const eventsBody = await eventsResponse.json();
    expect(eventsResponse.status(), bodyText(eventsBody)).toBe(200);
    expect(bodyText(eventsBody)).toContain(eventoA.id);
    expect(bodyText(eventsBody)).not.toContain(eventoB.id);
  });

  test('V-R.2 — Listagem e isolamento jogador', async () => {
    const [aResponse, bResponse] = await Promise.all([
      jogadorA1Context.get('/api/jogos'), jogadorB1Context.get('/api/jogos'),
    ]);
    const [aBody, bBody] = await Promise.all([aResponse.json(), bResponse.json()]);
    expect(aResponse.status(), bodyText(aBody)).toBe(200);
    expect(bResponse.status(), bodyText(bBody)).toBe(200);
    expect(bodyText(aBody)).toContain(jogoA);
    expect(bodyText(aBody)).not.toContain(jogoB);
    expect(bodyText(bBody)).toContain(jogoB);
    expect(bodyText(bBody)).not.toContain(jogoA);
    const idsA = (JSON.stringify(aBody).match(new RegExp(jogoA, 'g')) ?? []).length;
    const idsB = (JSON.stringify(bBody).match(new RegExp(jogoB, 'g')) ?? []).length;
    expect(idsA, bodyText(aBody)).toBeGreaterThan(0);
    expect(idsB, bodyText(bBody)).toBeGreaterThan(0);
  });

  test('V-R.3 — Compra própria, saldo, participação e stock', async () => {
    const response = await buy(jogadorA1Context, jogoA, 1, `vp-p3-${suffix}`);
    const body = await response.json();
    expect(response.status(), bodyText(body)).toBe(201);
    participacaoA1 = (await prisma.participacao.findFirstOrThrow({
      where: { jogoId: jogoA, userId: jogadorA1.id }, orderBy: { createdAt: 'desc' },
    })).id;
    const [player, participation, game] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: participacaoA1 } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } }),
    ]);
    expect(player.saldoCents, JSON.stringify({ body, saldo: player.saldoCents })).toBe(4800);
    expect(participation.userId).toBe(jogadorA1.id);
    expect(participation.valorPagoCents).toBe(200);
    expect(game.stockAtual).toBe(9);
  });

  test('V-R.4 — Compra cruzada bloqueada sem mutação financeira', async () => {
    const beforeA = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } })).saldoCents;
    const beforeB = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorB1.id } })).saldoCents;
    const [aToB, bToA] = await Promise.all([
      buy(jogadorA1Context, jogoB, 2, `vp-p4-a-b-${suffix}`),
      buy(jogadorB1Context, jogoA, 2, `vp-p4-b-a-${suffix}`),
    ]);
    const [aBody, bBody] = await Promise.all([aToB.json(), bToA.json()]);
    expect(aToB.status(), bodyText(aBody)).toBe(403);
    expect(bToA.status(), bodyText(bBody)).toBe(403);
    const [afterA, afterB, foreignCount] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } }),
      prisma.user.findUniqueOrThrow({ where: { id: jogadorB1.id } }),
      prisma.participacao.count({ where: { jogoId: jogoA, userId: jogadorB1.id } }),
    ]);
    expect(afterA.saldoCents, JSON.stringify({ aBody, saldo: afterA.saldoCents })).toBe(beforeA);
    expect(afterB.saldoCents, JSON.stringify({ bBody, saldo: afterB.saldoCents })).toBe(beforeB);
    expect(foreignCount).toBe(0);
  });

  test('V-R.5 — Conflito de casa sem débito nem alteração de stock', async () => {
    const beforePlayer = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA2.id } })).saldoCents;
    const beforeGame = (await prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } })).stockAtual;
    const response = await buy(jogadorA2Context, jogoA, 1, `vp-p5-conflict-${suffix}`);
    const body = await response.json();
    expect(response.status(), bodyText(body)).toBe(409);
    const [afterPlayer, afterGame] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA2.id } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } }),
    ]);
    expect(afterPlayer.saldoCents, JSON.stringify({ body, saldo: afterPlayer.saldoCents })).toBe(beforePlayer);
    expect(afterGame.stockAtual, JSON.stringify({ body, stock: afterGame.stockAtual })).toBe(beforeGame);
  });

  test('V-R.6 — Admin leitura sem dados de outro tenant', async () => {
    // A2 compra uma casa livre para que a listagem autorizada contenha ambos os jogadores A.
    const ownPurchase = await buy(jogadorA2Context, jogoA, 3, `vp-p6-a2-${suffix}`);
    const ownPurchaseBody = await ownPurchase.json();
    expect(ownPurchase.status(), bodyText(ownPurchaseBody)).toBe(201);
    participacaoA2 = (await prisma.participacao.findFirstOrThrow({
      where: { jogoId: jogoA, userId: jogadorA2.id }, orderBy: { createdAt: 'desc' },
    })).id;

    const [allowed, denied] = await Promise.all([
      adminAContext.get(`/api/participacoes?jogoId=${jogoA}`),
      adminBContext.get(`/api/participacoes?jogoId=${jogoA}`),
    ]);
    const [allowedBody, deniedBody] = await Promise.all([allowed.json(), denied.json()]);
    expect(allowed.status(), bodyText(allowedBody)).toBe(200);
    expect(bodyText(allowedBody)).toContain(jogadorA1.id);
    expect(bodyText(allowedBody)).toContain(jogadorA2.id);
    expect([200, 403]).toContain(denied.status());
    if (denied.status() === 200) {
      expect(bodyText(deniedBody)).not.toContain(jogadorA1.id);
      expect(bodyText(deniedBody)).not.toContain(jogadorA2.id);
    }
    expect(bodyText(deniedBody)).not.toContain(jogadorA1.email);
    expect(bodyText(deniedBody)).not.toContain(jogadorA2.email);
    console.log('V-R.6 payload Admin B:', bodyText(deniedBody));
  });

  test('V-R.7 — IDOR por ID sem fuga de PII', async () => {
    if (!participacaoA1) throw new Error('V-R.3 não criou participação A1.');
    const [adminResponse, playerResponse] = await Promise.all([
      adminBContext.get(`/api/participacoes/${participacaoA1}`),
      jogadorB1Context.get(`/api/participacoes/${participacaoA1}`),
    ]);
    const [adminBody, playerBody] = await Promise.all([adminResponse.json(), playerResponse.json()]);
    expect(adminResponse.status(), bodyText(adminBody)).toBe(403);
    expect(playerResponse.status(), bodyText(playerBody)).toBe(403);
    const responseText = bodyText({ adminBody, playerBody });
    for (const pii of [jogadorA1.email, `Jogador A1 ${suffix}`, String(4800), 'telefone']) {
      expect(responseText, responseText).not.toContain(pii);
    }
  });

  test('V-R.8 — Fecho, sorteio, isolamento e idempotência', async () => {
    const commit = await adminAContext.patch('/api/sorteios', { data: { jogoId: jogoA, action: 'commit' } });
    const commitBody = await commit.json();
    expect(commit.status(), bodyText(commitBody)).toBe(200);
    const foreignCommit = await adminBContext.patch('/api/sorteios', { data: { jogoId: jogoA, action: 'commit' } });
    const foreignCommitBody = await foreignCommit.json();
    expect(foreignCommit.status(), bodyText(foreignCommitBody)).toBe(403);

    const foreignReveal = await adminBContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const foreignRevealBody = await foreignReveal.json();
    expect(foreignReveal.status(), bodyText(foreignRevealBody)).toBe(403);
    const reveal = await adminAContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const revealBody = await reveal.json();
    expect(reveal.status(), bodyText(revealBody)).toBe(200);

    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } });
    const participations = await prisma.participacao.findMany({ where: { jogoId: jogoA } });
    const winners = await prisma.vencedorSorteio.findMany({ where: { sorteio: { jogoId: jogoA } } });
    vencedorId = winners[0]?.participacaoId ?? participations.find((p) => p.ganhador)?.id;
    expect(winners.length, JSON.stringify({ revealBody, winners, game })).toBeLessThanOrEqual(1);
    expect(game.isFinalizado).toBe(true);

    const repeat = await adminAContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const repeatBody = await repeat.json();
    expect(repeat.status(), bodyText(repeatBody)).toBe(400);
  });

  test('V-R.9 — convert-prize isolamento cross-tenant determinístico', async () => {
    jogadorA3 = await prisma.user.create({
      data: {
        email: `jogador-a3-${suffix}@audit.test`,
        password: await bcrypt.hash(password, 10),
        nome: 'Jogador A3',
        role: 'user',
        aldeiaId: aldeiaA.id,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });

    const participacaoVencedora = await prisma.participacao.create({
      data: {
        userId: jogadorA3.id,
        jogoId: jogoA,
        dadosParticipacao: JSON.stringify({ numero: 4 }),
        valorPagoCents: 200,
        metodoPagamento: 'saldo',
        estadoPagamento: 'concluido',
        ganhador: true,
        premioEntregue: false,
      },
    });

    const resA = await adminAContext.post('/api/admin/convert-prize', {
      data: {
        participacaoId: participacaoVencedora.id,
        valor: 100,
        observacoes: 'V-R.9 determinístico — conversão do prémio na aldeia A.',
      },
    });
    const bodyA = await resA.json();
    expect(resA.status(), bodyText(bodyA)).toBe(200);

    const jogadorA3Final = await prisma.user.findUniqueOrThrow({
      where: { id: jogadorA3.id },
    });
    expect(jogadorA3Final.saldoCents).toBe(10000);

    const resB = await adminBContext.post('/api/admin/convert-prize', {
      data: {
        participacaoId: participacaoVencedora.id,
        valor: 100,
        observacoes: 'Tentativa cross-tenant V-R.9.',
      },
    });
    expect(resB.status(), await resB.text()).toBe(403);

    const after = await prisma.user.findUniqueOrThrow({
      where: { id: jogadorA3.id },
    });
    expect(after.saldoCents).toBe(10000);

    const [transacoesB, txPremio] = await Promise.all([
      adminBContext.get('/api/admin/transacoes'),
      prisma.transacao.findFirst({
        where: {
          userId: jogadorA3.id,
          tipo: 'premio_dinheiro',
          referencia: participacaoVencedora.id,
        },
      }),
    ]);
    const bodyB = await transacoesB.json();
    expect(transacoesB.status(), bodyText(bodyB)).toBe(200);
    expect(txPremio).not.toBeNull();
    const transacaoIds = bodyB.data.map((t: { id: string }) => t.id);
    expect(transacaoIds).not.toContain(txPremio!.id);
  });

  test.afterAll(async () => {
    await Promise.all([
      adminAContext?.dispose(), adminBContext?.dispose(),
      jogadorA1Context?.dispose(), jogadorA2Context?.dispose(), jogadorB1Context?.dispose(),
    ]);
    const userIds = [adminA?.id, adminB?.id, jogadorA1?.id, jogadorA2?.id, jogadorB1?.id, jogadorA3?.id]
      .filter(Boolean) as string[];
    const aldeiaIds = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (userIds.length || aldeiaIds.length) {
      await cleanupTenantFixtures(prisma, userIds, aldeiaIds);
    }
    await prisma.$disconnect();
  });
});async function createRifa(context: APIRequestContext, nome: string, eventoId: string): Promise<string> {
  const response = await context.post('/api/jogos', {
    data: {
      nome, tipo: 'rifa', descricao: 'Vistoria vertical F6 — isolamento Rifa.',
      configuracao: {
        numeroInicial: 1, numeroFinal: 10,
        dataSorteio: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        horaSorteio: '20:00', localSorteio: 'Vistoria F6',
        cashbackPercent: 0,
      },
      preco: 2, stockInicial: 10, limitePorUsuario: 0, eventoId, estado: 'aberto',
      modoSorteio: 'app',
      premios: [{
        nome: 'Prémio Vistoria Rifa', descricao: 'Prémio monetário E2E.',
        valorDinheiroAlternativeCents: 10000, percentagem: 100, ordem: 0,
      }],
    },
  });
  const body = await response.json();
  expect(response.status(), JSON.stringify(body)).toBe(201);
  expect(body.success, JSON.stringify(body)).toBe(true);
  expect(body.data.precoCents, JSON.stringify(body)).toBe(200);
  return body.data.id as string;
}

async function buy(context: APIRequestContext, jogoId: string, casa: string, key: string) {
  const letra = casa.replace(/[0-9]/g, '');
  const numero = Number(casa.replace(/[A-Z]/g, ''));
  return context.post('/api/participacoes', {
    headers: { 'Idempotency-Key': key },
    data: {
      jogoId, dadosParticipacao: { coordenadas: [{ letra, numero }] },
      quantidade: 1, metodoPagamento: 'saldo',
    },
  });
}

function bodyText(body: unknown): string {
  return JSON.stringify(body);
}

test.describe('F6 — Vistoria vertical Rifa: isolamento multi-tenant V-R.1 a V-R.9', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({
      data: { nome: `Vistoria Rifa A ${suffix}`, slug: `vistoria-rifa-a-${suffix}` },
      select: { id: true },
    });
    aldeiaB = await prisma.aldeia.create({
      data: { nome: `Vistoria Rifa B ${suffix}`, slug: `vistoria-rifa-b-${suffix}` },
      select: { id: true },
    });

    const [createPermission, managePermission, manageUsersPermission] = await Promise.all([
      prisma.permission.upsert({
        where: { key: PermissionKey.CREATE_JOGO },
        create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — vistoria F6' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_ALDEIA },
        create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — vistoria F6' },
        update: {},
      }),
      prisma.permission.upsert({
        where: { key: PermissionKey.MANAGE_USERS },
        create: { key: PermissionKey.MANAGE_USERS, description: 'Gerir utilizadores — vistoria F6' },
        update: {},
      }),
    ]);
    const role = await prisma.role.upsert({
      where: { name: RoleName.ALDEIA_ADMIN },
      create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — vistoria F6' },
      update: {},
    });
    for (const permission of [createPermission, managePermission, manageUsersPermission]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    [adminA, adminB, jogadorA1, jogadorA2, jogadorB1] = await Promise.all([
      prisma.user.create({ data: {
        email: `vp-admin-a-${suffix}@audit.test`, password: passwordHash, nome: `Admin A ${suffix}`,
        role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-admin-b-${suffix}@audit.test`, password: passwordHash, nome: `Admin B ${suffix}`,
        role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-a1-${suffix}@audit.test`, password: passwordHash, nome: `Jogador A1 ${suffix}`,
        role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-a2-${suffix}@audit.test`, password: passwordHash, nome: `Jogador A2 ${suffix}`,
        role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
      prisma.user.create({ data: {
        email: `vp-jogador-b1-${suffix}@audit.test`, password: passwordHash, nome: `Jogador B1 ${suffix}`,
        role: 'user', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 5000,
      }, select: { id: true, email: true } }),
    ]);
    await prisma.userGlobalRole.createMany({
      data: [{ userId: adminA.id, roleId: role.id }, { userId: adminB.id, roleId: role.id }],
    });
    await prisma.twoFactorAuth.createMany({
      data: [adminA, adminB].map((user) => ({
        userId: user.id, secret: mfaSecret, enabled: true, lastUsedToken: null,
      })),
    });

    [eventoA, eventoB] = await Promise.all([
      prisma.evento.create({ data: {
        nome: `Evento Rifa A ${suffix}`, slug: `evento-rifa-a-${suffix}`,
        descricao: 'Evento A — vistoria de isolamento.', dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), estado: 'ativo',
        publico: true, aldeiaId: aldeiaA.id,
      }, select: { id: true } }),
      prisma.evento.create({ data: {
        nome: `Evento Rifa B ${suffix}`, slug: `evento-rifa-b-${suffix}`,
        descricao: 'Evento B — vistoria de isolamento.', dataInicio: new Date(Date.now() - 60_000),
        dataFim: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), estado: 'ativo',
        publico: true, aldeiaId: aldeiaB.id,
      }, select: { id: true } }),
    ]);

    const contexts = await Promise.all([
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }), playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }), playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
      playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } }),
    ]);
    [adminAContext, adminBContext, jogadorA1Context, jogadorA2Context, jogadorB1Context] = contexts;
    await Promise.all([
      loginAs(adminAContext, adminA.email, password),
      loginAs(adminBContext, adminB.email, password),
      loginAs(jogadorA1Context, jogadorA1.email, password),
      loginAs(jogadorA2Context, jogadorA2.email, password),
      loginAs(jogadorB1Context, jogadorB1.email, password),
    ]);
  });

  test('V-R.1 — Criação e isolamento admin', async () => {
    jogoA = await createRifa(adminAContext, `Rifa A ${suffix}`, eventoA.id);
    const crossAdmin = await adminBContext.post('/api/jogos', { data: {
      nome: `Tentativa Admin B em A ${suffix}`, tipo: 'rifa_da_vaca',
      configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
      stockInicial: 10, eventoId: eventoA.id,
      
    } });
    const crossAdminBody = await crossAdmin.json();
    expect(crossAdmin.status(), bodyText(crossAdminBody)).toBe(403);

    jogoB = await createRifa(adminBContext, `Rifa B ${suffix}`, eventoB.id);
    const crossEvent = await adminAContext.post('/api/jogos', { data: {
      nome: `Tentativa Admin A em B ${suffix}`, tipo: 'rifa_da_vaca',
      configuracao: { cashbackPercent: 0 }, preco: 2, custoQuadrado: 2,
      stockInicial: 10, eventoId: eventoB.id,
      
    } });
    const crossEventBody = await crossEvent.json();
    expect(crossEvent.status(), bodyText(crossEventBody)).toBe(403);

    const eventsResponse = await adminAContext.get('/api/eventos');
    const eventsBody = await eventsResponse.json();
    expect(eventsResponse.status(), bodyText(eventsBody)).toBe(200);
    expect(bodyText(eventsBody)).toContain(eventoA.id);
    expect(bodyText(eventsBody)).not.toContain(eventoB.id);
  });

  test('V-R.2 — Listagem e isolamento jogador', async () => {
    const [aResponse, bResponse] = await Promise.all([
      jogadorA1Context.get('/api/jogos'), jogadorB1Context.get('/api/jogos'),
    ]);
    const [aBody, bBody] = await Promise.all([aResponse.json(), bResponse.json()]);
    expect(aResponse.status(), bodyText(aBody)).toBe(200);
    expect(bResponse.status(), bodyText(bBody)).toBe(200);
    expect(bodyText(aBody)).toContain(jogoA);
    expect(bodyText(aBody)).not.toContain(jogoB);
    expect(bodyText(bBody)).toContain(jogoB);
    expect(bodyText(bBody)).not.toContain(jogoA);
    const idsA = (JSON.stringify(aBody).match(new RegExp(jogoA, 'g')) ?? []).length;
    const idsB = (JSON.stringify(bBody).match(new RegExp(jogoB, 'g')) ?? []).length;
    expect(idsA, bodyText(aBody)).toBeGreaterThan(0);
    expect(idsB, bodyText(bBody)).toBeGreaterThan(0);
  });

  test('V-R.3 — Compra própria, saldo, participação e stock', async () => {
    const response = await buy(jogadorA1Context, jogoA, 1, `vp-p3-${suffix}`);
    const body = await response.json();
    expect(response.status(), bodyText(body)).toBe(201);
    participacaoA1 = (await prisma.participacao.findFirstOrThrow({
      where: { jogoId: jogoA, userId: jogadorA1.id }, orderBy: { createdAt: 'desc' },
    })).id;
    const [player, participation, game] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } }),
      prisma.participacao.findUniqueOrThrow({ where: { id: participacaoA1 } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } }),
    ]);
    expect(player.saldoCents, JSON.stringify({ body, saldo: player.saldoCents })).toBe(4800);
    expect(participation.userId).toBe(jogadorA1.id);
    expect(participation.valorPagoCents).toBe(200);
    expect(game.stockAtual).toBe(9);
  });

  test('V-R.4 — Compra cruzada bloqueada sem mutação financeira', async () => {
    const beforeA = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } })).saldoCents;
    const beforeB = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorB1.id } })).saldoCents;
    const [aToB, bToA] = await Promise.all([
      buy(jogadorA1Context, jogoB, 2, `vp-p4-a-b-${suffix}`),
      buy(jogadorB1Context, jogoA, 2, `vp-p4-b-a-${suffix}`),
    ]);
    const [aBody, bBody] = await Promise.all([aToB.json(), bToA.json()]);
    expect(aToB.status(), bodyText(aBody)).toBe(403);
    expect(bToA.status(), bodyText(bBody)).toBe(403);
    const [afterA, afterB, foreignCount] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id } }),
      prisma.user.findUniqueOrThrow({ where: { id: jogadorB1.id } }),
      prisma.participacao.count({ where: { jogoId: jogoA, userId: jogadorB1.id } }),
    ]);
    expect(afterA.saldoCents, JSON.stringify({ aBody, saldo: afterA.saldoCents })).toBe(beforeA);
    expect(afterB.saldoCents, JSON.stringify({ bBody, saldo: afterB.saldoCents })).toBe(beforeB);
    expect(foreignCount).toBe(0);
  });

  test('V-R.5 — Conflito de casa sem débito nem alteração de stock', async () => {
    const beforePlayer = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA2.id } })).saldoCents;
    const beforeGame = (await prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } })).stockAtual;
    const response = await buy(jogadorA2Context, jogoA, 1, `vp-p5-conflict-${suffix}`);
    const body = await response.json();
    expect(response.status(), bodyText(body)).toBe(409);
    const [afterPlayer, afterGame] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA2.id } }),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } }),
    ]);
    expect(afterPlayer.saldoCents, JSON.stringify({ body, saldo: afterPlayer.saldoCents })).toBe(beforePlayer);
    expect(afterGame.stockAtual, JSON.stringify({ body, stock: afterGame.stockAtual })).toBe(beforeGame);
  });

  test('V-R.6 — Admin leitura sem dados de outro tenant', async () => {
    // A2 compra uma casa livre para que a listagem autorizada contenha ambos os jogadores A.
    const ownPurchase = await buy(jogadorA2Context, jogoA, 3, `vp-p6-a2-${suffix}`);
    const ownPurchaseBody = await ownPurchase.json();
    expect(ownPurchase.status(), bodyText(ownPurchaseBody)).toBe(201);
    participacaoA2 = (await prisma.participacao.findFirstOrThrow({
      where: { jogoId: jogoA, userId: jogadorA2.id }, orderBy: { createdAt: 'desc' },
    })).id;

    const [allowed, denied] = await Promise.all([
      adminAContext.get(`/api/participacoes?jogoId=${jogoA}`),
      adminBContext.get(`/api/participacoes?jogoId=${jogoA}`),
    ]);
    const [allowedBody, deniedBody] = await Promise.all([allowed.json(), denied.json()]);
    expect(allowed.status(), bodyText(allowedBody)).toBe(200);
    expect(bodyText(allowedBody)).toContain(jogadorA1.id);
    expect(bodyText(allowedBody)).toContain(jogadorA2.id);
    expect([200, 403]).toContain(denied.status());
    if (denied.status() === 200) {
      expect(bodyText(deniedBody)).not.toContain(jogadorA1.id);
      expect(bodyText(deniedBody)).not.toContain(jogadorA2.id);
    }
    expect(bodyText(deniedBody)).not.toContain(jogadorA1.email);
    expect(bodyText(deniedBody)).not.toContain(jogadorA2.email);
    console.log('V-R.6 payload Admin B:', bodyText(deniedBody));
  });

  test('V-R.7 — IDOR por ID sem fuga de PII', async () => {
    if (!participacaoA1) throw new Error('V-R.3 não criou participação A1.');
    const [adminResponse, playerResponse] = await Promise.all([
      adminBContext.get(`/api/participacoes/${participacaoA1}`),
      jogadorB1Context.get(`/api/participacoes/${participacaoA1}`),
    ]);
    const [adminBody, playerBody] = await Promise.all([adminResponse.json(), playerResponse.json()]);
    expect(adminResponse.status(), bodyText(adminBody)).toBe(403);
    expect(playerResponse.status(), bodyText(playerBody)).toBe(403);
    const responseText = bodyText({ adminBody, playerBody });
    for (const pii of [jogadorA1.email, `Jogador A1 ${suffix}`, String(4800), 'telefone']) {
      expect(responseText, responseText).not.toContain(pii);
    }
  });

  test('V-R.8 — Fecho, sorteio, isolamento e idempotência', async () => {
    const commit = await adminAContext.patch('/api/sorteios', { data: { jogoId: jogoA, action: 'commit' } });
    const commitBody = await commit.json();
    expect(commit.status(), bodyText(commitBody)).toBe(200);
    const foreignCommit = await adminBContext.patch('/api/sorteios', { data: { jogoId: jogoA, action: 'commit' } });
    const foreignCommitBody = await foreignCommit.json();
    expect(foreignCommit.status(), bodyText(foreignCommitBody)).toBe(403);

    const foreignReveal = await adminBContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const foreignRevealBody = await foreignReveal.json();
    expect(foreignReveal.status(), bodyText(foreignRevealBody)).toBe(403);
    const reveal = await adminAContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const revealBody = await reveal.json();
    expect(reveal.status(), bodyText(revealBody)).toBe(200);

    const game = await prisma.jogo.findUniqueOrThrow({ where: { id: jogoA } });
    const participations = await prisma.participacao.findMany({ where: { jogoId: jogoA } });
    const winners = await prisma.vencedorSorteio.findMany({ where: { sorteio: { jogoId: jogoA } } });
    vencedorId = winners[0]?.participacaoId ?? participations.find((p) => p.ganhador)?.id;
    expect(winners.length, JSON.stringify({ revealBody, winners, game })).toBeLessThanOrEqual(1);
    expect(game.isFinalizado).toBe(true);

    const repeat = await adminAContext.post('/api/sorteios', { data: { jogoId: jogoA } });
    const repeatBody = await repeat.json();
    expect(repeat.status(), bodyText(repeatBody)).toBe(400);
  });

  test('V-R.9 — convert-prize isolamento cross-tenant determinístico', async () => {
    jogadorA3 = await prisma.user.create({
      data: {
        email: `jogador-a3-${suffix}@audit.test`,
        password: await bcrypt.hash(password, 10),
        nome: 'Jogador A3',
        role: 'user',
        aldeiaId: aldeiaA.id,
        emailVerificado: true,
        saldoCents: 0,
      },
      select: { id: true, email: true },
    });

    const participacaoVencedora = await prisma.participacao.create({
      data: {
        userId: jogadorA3.id,
        jogoId: jogoA,
        dadosParticipacao: JSON.stringify({ numero: 4 }),
        valorPagoCents: 200,
        metodoPagamento: 'saldo',
        estadoPagamento: 'concluido',
        ganhador: true,
        premioEntregue: false,
      },
    });

    const resA = await adminAContext.post('/api/admin/convert-prize', {
      data: {
        participacaoId: participacaoVencedora.id,
        valor: 100,
        observacoes: 'V-R.9 determinístico — conversão do prémio na aldeia A.',
      },
    });
    const bodyA = await resA.json();
    expect(resA.status(), bodyText(bodyA)).toBe(200);

    const jogadorA3Final = await prisma.user.findUniqueOrThrow({
      where: { id: jogadorA3.id },
    });
    expect(jogadorA3Final.saldoCents).toBe(10000);

    const resB = await adminBContext.post('/api/admin/convert-prize', {
      data: {
        participacaoId: participacaoVencedora.id,
        valor: 100,
        observacoes: 'Tentativa cross-tenant V-R.9.',
      },
    });
    expect(resB.status(), await resB.text()).toBe(403);

    const after = await prisma.user.findUniqueOrThrow({
      where: { id: jogadorA3.id },
    });
    expect(after.saldoCents).toBe(10000);

    const [transacoesB, txPremio] = await Promise.all([
      adminBContext.get('/api/admin/transacoes'),
      prisma.transacao.findFirst({
        where: {
          userId: jogadorA3.id,
          tipo: 'premio_dinheiro',
          referencia: participacaoVencedora.id,
        },
      }),
    ]);
    const bodyB = await transacoesB.json();
    expect(transacoesB.status(), bodyText(bodyB)).toBe(200);
    expect(txPremio).not.toBeNull();
    const transacaoIds = bodyB.data.map((t: { id: string }) => t.id);
    expect(transacaoIds).not.toContain(txPremio!.id);
  });

  test.afterAll(async () => {
    await Promise.all([
      adminAContext?.dispose(), adminBContext?.dispose(),
      jogadorA1Context?.dispose(), jogadorA2Context?.dispose(), jogadorB1Context?.dispose(),
    ]);
    const userIds = [adminA?.id, adminB?.id, jogadorA1?.id, jogadorA2?.id, jogadorB1?.id, jogadorA3?.id]
      .filter(Boolean) as string[];
    const aldeiaIds = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (userIds.length || aldeiaIds.length) {
      await cleanupTenantFixtures(prisma, userIds, aldeiaIds);
    }
    await prisma.$disconnect();
  });
});
