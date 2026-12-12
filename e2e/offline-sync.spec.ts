import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { test, expect } from '@playwright/test';
import { loginAs } from './helpers/auth';

const prisma = new PrismaClient();
const aldeiaId = 'aldeia-vale-azenha';
const suffix = `offline-sync-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const password = 'Offline-Sync-123!';
let sellerId = '';
let eventId = '';
let gameId = '';
const browserConsole: string[] = [];
const browserResponses: Array<{ url: string; status: number }> = [];

test('POS guarda venda offline, recarrega e sincroniza exactamente uma vez', async ({ page, context }, testInfo) => {
  page.on('console', (message) => browserConsole.push(`[${message.type()}] ${message.text()}`));
  page.on('response', (response) => browserResponses.push({
    url: response.url(),
    status: response.status(),
  }));
  const gestor = await prisma.role.findUniqueOrThrow({ where: { name: 'GESTOR' } });
  const seller = await prisma.user.create({ data: {
    nome: 'Vendedor Offline E2E', email: `offline-${suffix}@audit.test`,
    password: await bcrypt.hash(password, 10), role: 'vendedor', aldeiaId,
    emailVerificado: true, onboardingCompleted: true, saldoCents: 0, comissaoTotalCents: 0,
  }, select: { id: true } });
  sellerId = seller.id;
  await prisma.userGlobalRole.create({ data: { userId: sellerId, roleId: gestor.id } });
  await prisma.userAldeiaRole.create({ data: { userId: sellerId, aldeiaId, roleId: gestor.id } });

  const event = await prisma.evento.create({ data: {
    nome: `Evento POS offline ${suffix}`, slug: `evento-${suffix}`,
    dataInicio: new Date(Date.now() - 60_000), dataFim: new Date(Date.now() + 86_400_000),
    estado: 'ativo', publico: true, aldeiaId,
  }, select: { id: true } });
  eventId = event.id;
  const game = await prisma.jogo.create({ data: {
    nome: `Raspadinha offline ${suffix}`, tipo: 'raspadinha',
    configuracao: JSON.stringify({
      premios: [{ nome: 'Prémio Offline', valorDinheiroAlternativeCents: 500, percentagem: 1 }],
    }),
    precoCents: 100, stockInicial: 100, stockAtual: 100,
    estado: 'aberto', dataAbertura: new Date(), eventoId: eventId, aldeiaId,
    modoSorteio: 'app',
  }, select: { id: true } });
  gameId = game.id;

  const auth = await loginAs(page.request, `offline-${suffix}@audit.test`, password);
  await page.addInitScript(({ token, user }) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
  }, { token: auth.token, user: auth.user });
  await page.goto('/vendedordashboard');
  await expect(page.getByText('POS', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.getByText('POS', { exact: true }).first().click();
  await expect(page.getByText(`Raspadinha offline ${suffix}`)).toBeVisible({ timeout: 30_000 });

  await context.setOffline(true);
  await expect(page.getByText(/Offline/)).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`Raspadinha offline ${suffix}`) }).click();
  await page.getByRole('button', { name: /Configurar Venda/ }).click();
  await page.getByRole('button', { name: 'Próximo' }).click();
  await page.getByPlaceholder('Ex: João Silva').fill('Cliente Offline');
  await page.getByPlaceholder('912 345 678').fill('912345678');
  // A API exige email confirmado para a venda de uma raspadinha em POS.
  await page.getByPlaceholder('exemplo@email.com').fill(`cliente-${suffix}@audit.test`);
  await page.getByRole('button', { name: /Confirmar Venda/ }).click();
  await expect(page.getByText(/Offline \(1 venda\(s\) pendente\(s\)\)/)).toBeVisible({ timeout: 15_000 });

  await context.setOffline(false);
  // Reabrir directamente o separador POS mantém POSView montado e activa o hook de sincronização.
  await page.goto('/vendedordashboard?tab=pos');
  await expect(page.getByText('POS', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(`Raspadinha offline ${suffix}`)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => prisma.participacao.count({ where: { jogoId: gameId, vendedorId: sellerId } }), {
    timeout: 60_000, intervals: [500, 1000, 2000],
  }).toBe(1);
  await expect.poll(async () => {
    const row = await prisma.participacao.findMany({ where: { jogoId: gameId, vendedorId: sellerId } });
    return row.length;
  }).toBe(1);
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('aldeias_offline_sales')), {
    timeout: 30_000,
  }).toBeNull();
});

test.afterEach(async ({}, testInfo) => {
  await testInfo.attach('browser-diagnostics', {
    body: JSON.stringify({ console: browserConsole, responses: browserResponses }, null, 2),
    contentType: 'application/json',
  });
});

test.afterAll(async () => {
  await prisma.$transaction(async (tx) => {
    if (gameId) {
      await tx.posOperation.deleteMany({ where: { scope: `user:${sellerId}` } });
      await tx.numeroVendido.deleteMany({ where: { jogoId: gameId } });
      await tx.participacao.deleteMany({ where: { jogoId: gameId } });
      await tx.gameAnalytics.deleteMany({ where: { gameId } });
      await tx.jogo.deleteMany({ where: { id: gameId } });
    }
    if (eventId) await tx.evento.deleteMany({ where: { id: eventId } });
    if (sellerId) {
      await tx.refreshToken.deleteMany({ where: { userId: sellerId } });
      await tx.logAcesso.deleteMany({ where: { userId: sellerId } });
      await tx.transacao.deleteMany({ where: { userId: sellerId } });
      await tx.auditLog.deleteMany({ where: { userId: sellerId } });
      await tx.userGlobalRole.deleteMany({ where: { userId: sellerId } });
      await tx.userAldeiaRole.deleteMany({ where: { userId: sellerId } });
      await tx.user.deleteMany({ where: { id: sellerId } });
    }
  });
  await prisma.$disconnect();
});
