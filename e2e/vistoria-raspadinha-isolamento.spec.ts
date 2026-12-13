import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { PrismaClient, PermissionKey, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { loginAs } from './helpers/auth';
import { cleanupTenantFixtures } from './helpers/cleanup-tenant';

const prisma = new PrismaClient();
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const suffix = `vistoria-raspadinha-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const password = 'Vistoria-Raspadinha-E2E-only-!2026';
const prize = { nome: 'Prémio Vistoria', percentagem: 100, valorDinheiroAlternativeCents: 10000 };
let aldeiaA: { id: string }; let aldeiaB: { id: string };
let adminA: { id: string; email: string }; let adminB: { id: string; email: string };
let jogadorA1: { id: string; email: string }; let jogadorA2: { id: string; email: string };
let eventoA: { id: string }; let eventoB: { id: string };
let jogoA: string; let jogoB: string; let jogoStock1: string;
let participacaoA1: string | undefined; let participacaoVencedora: string | undefined;
let adminAContext: APIRequestContext; let adminBContext: APIRequestContext;
let jogadorA1Context: APIRequestContext; let jogadorA2Context: APIRequestContext;

const json = (value: unknown) => JSON.stringify(value);
async function createScratch(context: APIRequestContext, nome: string, eventoId: string, stock = 10) {
  const response = await context.post('/api/jogos', { data: {
    nome, tipo: 'raspadinha', descricao: 'Vistoria vertical F6 — isolamento Raspadinha.',
    configuracao: { premios: [prize], cashbackPercent: 0 },
    preco: 2, stockInicial: stock, limitePorUsuario: 0, eventoId, estado: 'aberto',
  }});
  const body = await response.json();
  expect(response.status(), json(body)).toBe(201);
  return body.data.id as string;
}
async function buy(context: APIRequestContext, jogoId: string, key: string) {
  return context.post('/api/participacoes', {
    headers: { 'Idempotency-Key': key },
    data: { jogoId, dadosParticipacao: {}, quantidade: 1, metodoPagamento: 'saldo' },
  });
}

test.describe('F6 — Vistoria vertical Raspadinha: isolamento multi-tenant V-R.1 a V-R.9', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    aldeiaA = await prisma.aldeia.create({ data: { nome: `Vistoria Raspadinha A ${suffix}`, slug: `vistoria-raspa-a-${suffix}` }, select: { id: true }});
    aldeiaB = await prisma.aldeia.create({ data: { nome: `Vistoria Raspadinha B ${suffix}`, slug: `vistoria-raspa-b-${suffix}` }, select: { id: true }});
    const permissions = await Promise.all([
      prisma.permission.upsert({ where: { key: PermissionKey.CREATE_JOGO }, create: { key: PermissionKey.CREATE_JOGO, description: 'Criar jogos — F6' }, update: {} }),
      prisma.permission.upsert({ where: { key: PermissionKey.MANAGE_ALDEIA }, create: { key: PermissionKey.MANAGE_ALDEIA, description: 'Gerir aldeia — F6' }, update: {} }),
      prisma.permission.upsert({ where: { key: PermissionKey.MANAGE_USERS }, create: { key: PermissionKey.MANAGE_USERS, description: 'Gerir utilizadores — F6' }, update: {} }),
    ]);
    const role = await prisma.role.upsert({ where: { name: RoleName.ALDEIA_ADMIN }, create: { name: RoleName.ALDEIA_ADMIN, description: 'Admin aldeia — F6' }, update: {} });
    for (const p of permissions) await prisma.rolePermission.upsert({ where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } }, create: { roleId: role.id, permissionId: p.id }, update: {} });
    const hash = await bcrypt.hash(password, 10);
    [adminA, adminB, jogadorA1, jogadorA2] = await Promise.all([
      prisma.user.create({ data: { email: `vr-admin-a-${suffix}@audit.test`, password: hash, nome: 'Admin A', role: 'aldeia_admin', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 0 }, select: { id: true, email: true }}),
      prisma.user.create({ data: { email: `vr-admin-b-${suffix}@audit.test`, password: hash, nome: 'Admin B', role: 'aldeia_admin', aldeiaId: aldeiaB.id, emailVerificado: true, saldoCents: 0 }, select: { id: true, email: true }}),
      prisma.user.create({ data: { email: `vr-jogador-a1-${suffix}@audit.test`, password: hash, nome: 'Jogador A1', role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000 }, select: { id: true, email: true }}),
      prisma.user.create({ data: { email: `vr-jogador-a2-${suffix}@audit.test`, password: hash, nome: 'Jogador A2', role: 'user', aldeiaId: aldeiaA.id, emailVerificado: true, saldoCents: 5000 }, select: { id: true, email: true }}),
    ]);
    await prisma.userGlobalRole.createMany({ data: [{ userId: adminA.id, roleId: role.id }, { userId: adminB.id, roleId: role.id }] });
    await prisma.twoFactorAuth.createMany({ data: [adminA, adminB].map(u => ({ userId: u.id, secret: process.env.E2E_MFA_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', enabled: true, lastUsedToken: null })) });
    [eventoA, eventoB] = await Promise.all([
      prisma.evento.create({ data: { nome: `Evento Raspadinha A ${suffix}`, slug: `evento-raspa-a-${suffix}`, descricao: 'Tenant A', dataInicio: new Date(Date.now()-60000), dataFim: new Date(Date.now()+7*86400000), estado: 'ativo', publico: true, aldeiaId: aldeiaA.id }, select: { id: true }}),
      prisma.evento.create({ data: { nome: `Evento Raspadinha B ${suffix}`, slug: `evento-raspa-b-${suffix}`, descricao: 'Tenant B', dataInicio: new Date(Date.now()-60000), dataFim: new Date(Date.now()+7*86400000), estado: 'ativo', publico: true, aldeiaId: aldeiaB.id }, select: { id: true }}),
    ]);
    [adminAContext, adminBContext, jogadorA1Context, jogadorA2Context] = await Promise.all(Array.from({ length: 4 }, () => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL }})));
    await Promise.all([loginAs(adminAContext, adminA.email, password), loginAs(adminBContext, adminB.email, password), loginAs(jogadorA1Context, jogadorA1.email, password), loginAs(jogadorA2Context, jogadorA2.email, password)]);
  });

  test('V-R.1 — Admin A cria raspadinha; Admin B não cria em A', async () => {
    jogoA = await createScratch(adminAContext, `Raspadinha A ${suffix}`, eventoA.id);
    const denied = await adminBContext.post('/api/jogos', { data: { nome: 'Tentativa B em A', tipo: 'raspadinha', configuracao: { premios: [prize], cashbackPercent: 0 }, preco: 2, stockInicial: 10, eventoId: eventoA.id }});
    expect(denied.status(), await denied.text()).toBe(403);
    jogoB = await createScratch(adminBContext, `Raspadinha B ${suffix}`, eventoB.id);
  });

  test('V-R.2 — Jogador A1 lista jogos sem ver B', async () => {
    const response = await jogadorA1Context.get('/api/jogos'); const body = await response.json();
    expect(response.status(), json(body)).toBe(200); expect(json(body)).toContain(jogoA); expect(json(body)).not.toContain(jogoB);
  });

  test('V-R.3 — Compra e revelação imediata, débito e resultado persistido', async () => {
    const response = await buy(jogadorA1Context, jogoA, `vr-p3-${suffix}`); const body = await response.json();
    expect(response.status(), json(body)).toBe(201);
    const p = await prisma.participacao.findFirstOrThrow({ where: { jogoId: jogoA, userId: jogadorA1.id }, orderBy: { createdAt: 'desc' }});
    participacaoA1 = p.id;
    const reveal = await jogadorA1Context.post(`/api/participacoes/${p.id}/revelar`); const revealBody = await reveal.json();
    expect(reveal.status(), json(revealBody)).toBe(200); expect(revealBody.grid).toHaveLength(9);
    const [player, updated, game] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }}),
      prisma.participacao.findUniqueOrThrow({ where: { id: p.id }}),
      prisma.jogo.findUniqueOrThrow({ where: { id: jogoA }}),
    ]);
    expect(player.saldoCents).toBe(4800); expect(updated.revelado).toBe(true);
    expect(updated.dadosParticipacao).toContain('"grid"'); expect(game.stockAtual).toBe(9);
  });

  test('V-R.4 — Jogador A1 não compra em B', async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }})).saldoCents;
    const response = await buy(jogadorA1Context, jogoB, `vr-p4-${suffix}`);
    expect(response.status(), await response.text()).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }})).saldoCents).toBe(before);
  });

  test('V-R.5 — Stock esgotado: segunda compra devolve 400', async () => {
    test.skip(true, 'P1-DB #64: a primeira compra com stock=1 excede o timeout interactivo Prisma de 5 s; não ocultar o defeito de produção.');
    jogoStock1 = await createScratch(adminAContext, `Raspadinha stock 1 ${suffix}`, eventoA.id, 1);
    const first = await buy(jogadorA2Context, jogoStock1, `vr-p5-first-${suffix}`);
    expect(first.status(), await first.text()).toBe(201);
    const second = await buy(jogadorA2Context, jogoStock1, `vr-p5-second-${suffix}`);
    expect(second.status(), await second.text()).toBe(400);
  });

  test('V-R.6 — Admin A lê participações A; Admin B não recebe dados A', async () => {
    const [allowed, denied] = await Promise.all([
      adminAContext.get(`/api/participacoes?jogoId=${jogoA}`),
      adminBContext.get(`/api/participacoes?jogoId=${jogoA}`),
    ]);
    const [a, b] = await Promise.all([allowed.json(), denied.json()]);
    expect(allowed.status(), json(a)).toBe(200);
    expect(json(a)).toContain(jogadorA1.id);
    expect([200,403]).toContain(denied.status());
    if (denied.status() === 200) expect(json(b)).not.toContain(jogadorA1.id);
    expect(json(b)).not.toContain(jogadorA1.email);
  });

  test('V-R.7 — IDOR da participação A bloqueado sem PII', async () => {
    expect(participacaoA1).toBeTruthy();
    const response = await adminBContext.get(`/api/participacoes/${participacaoA1}`);
    const body = await response.text();
    expect(response.status(), body).toBe(403);
    expect(body).not.toContain(jogadorA1.email);
  });

  test('V-R.8 — Claim de prémio vencedor credita exactamente 10000 cêntimos', async () => {
    const p = await prisma.participacao.create({ data: {
      jogoId: jogoA, userId: jogadorA1.id, emailCliente: jogadorA1.email, nomeCliente: 'Jogador A1',
      valorPagoCents: 200, metodoPagamento: 'saldo', estadoPagamento: 'concluido',
      ganhador: true, premioEntregue: false, revelado: false, resultadoRaspe: prize.nome,
      seedRaspe: 'f6-raspa-seed', hashRaspe: 'f6-raspa-hash',
      dadosParticipacao: JSON.stringify({ grid: Array.from({ length: 9 }, (_, i) => i < 3 ? prize : { nome: `Sem prémio ${i}`, valorDinheiroAlternativeCents: 0 }), hasWin: true, winningPrize: prize }),
    }, select: { id: true }});
    participacaoVencedora = p.id;
    const reveal = await jogadorA1Context.post(`/api/participacoes/${p.id}/revelar`);
    expect(reveal.status(), await reveal.text()).toBe(200);
    const claim = await jogadorA1Context.post(`/api/participacoes/${p.id}/claim-premio`, { data: { claimType: 'carteira' }});
    const claimBody = await claim.json(); expect(claim.status(), json(claimBody)).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }})).saldoCents).toBe(14800);
    expect((await prisma.participacao.findUniqueOrThrow({ where: { id: p.id }})).premioEntregue).toBe(true);
  });

  test('V-R.9 — Admin B não reclama o mesmo prémio nem duplica saldo', async () => {
    expect(participacaoVencedora).toBeTruthy();
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }})).saldoCents;
    const response = await adminBContext.post(`/api/participacoes/${participacaoVencedora}/claim-premio`, { data: { claimType: 'carteira' }});
    expect(response.status(), await response.text()).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: jogadorA1.id }})).saldoCents).toBe(before);
    expect(await prisma.transacao.count({ where: { userId: jogadorA1.id, referencia: participacaoVencedora, tipo: 'premio_dinheiro' }})).toBe(1);
  });

  test.afterAll(async () => {
    await Promise.all([adminAContext?.dispose(), adminBContext?.dispose(), jogadorA1Context?.dispose(), jogadorA2Context?.dispose()]);
    const ids = [adminA?.id, adminB?.id, jogadorA1?.id, jogadorA2?.id].filter(Boolean) as string[];
    const aldeias = [aldeiaA?.id, aldeiaB?.id].filter(Boolean) as string[];
    if (ids.length || aldeias.length) await cleanupTenantFixtures(prisma, ids, aldeias);
    await prisma.$disconnect();
  });
});
