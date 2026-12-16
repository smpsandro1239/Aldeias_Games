// @vitest-environment node
/**
 * A01-004/A01-005 (rota) — consumo atómico de TOTP nos endpoints legados:
 * POST /api/auth/2fa (action=verify/disable) e POST /api/auth/mfa/verify.
 * Os helpers verifyMFAOTPOnce/verifyBackupCode já são CAS (testados em
 * auth-2fa-replay.test.ts); aqui prova-se que as ROTAS os usam — um código
 * consumido não pode ser reutilizado em replay sequencial nem em concorrência,
 * e a transição de estado (enabled) fica ligada ao claim.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type TfaRow = {
  userId: string;
  secret: string;
  enabled: boolean;
  lastUsedToken: string | null;
  backupCodes: string | null;
};

const store = vi.hoisted(() => {
  const state: { row: TfaRow | null } = { row: null };
  const matches = (row: TfaRow, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) => row[k as keyof TfaRow] === v);
  const twoFactorAuth = {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) =>
      state.row && state.row.userId === where.userId ? { ...state.row } : null
    ),
    update: vi.fn(async ({ data }: { data: Partial<TfaRow> }) => {
      if (state.row) Object.assign(state.row, data);
      return state.row ? { ...state.row } : null;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<TfaRow> }) => {
      if (!state.row || !matches(state.row, where)) return { count: 0 };
      Object.assign(state.row, data);
      return { count: 1 };
    }),
    upsert: vi.fn(async ({ where, update, create }: { where: { userId: string }; update: Partial<TfaRow>; create: Partial<TfaRow> }) => {
      if (state.row) Object.assign(state.row, update);
      else state.row = { userId: where.userId, secret: '', enabled: false, lastUsedToken: null, backupCodes: null, ...create } as TfaRow;
      return { ...state.row };
    }),
  };
  const user = {
    findUnique: vi.fn(async () => ({ id: 'user-1', email: 'utilizador@teste.pt' })),
  };
  const db = { twoFactorAuth, user };
  return { state, twoFactorAuth, user, db };
});

vi.mock('@/lib/db', () => ({ default: store.db, prisma: store.db }));
vi.mock('@/lib/auth', () => ({
  getFullUserFromRequest: vi.fn(async () => ({ id: 'user-1', email: 'utilizador@teste.pt', role: 'user' })),
  getUserFromRequest: vi.fn(async () => ({ userId: 'user-1', email: 'utilizador@teste.pt', role: 'user' })),
}));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, resetTime: new Date(Date.now() + 60_000) })),
  createRateLimitResponse: vi.fn(() => new Response(JSON.stringify({ error: 'rate limited' }), { status: 429 })),
  rateLimitConfigs: { twoFactor: {}, login: {} },
}));
vi.mock('@/lib/audit', () => ({
  logCRUD: vi.fn(async () => undefined),
  getClientIP: vi.fn(() => '127.0.0.1'),
}));
vi.mock('@/lib/auth-options', () => ({ authOptions: {} }));

import { NextRequest } from 'next/server';
import { POST as post2fa } from '@/app/api/auth/2fa/route';
import { POST as postMfaVerify } from '@/app/api/auth/mfa/verify/route';
import { generateMFASecret, generateMFAOTP } from '@/lib/mfa';

const SECRET = generateMFASecret();

function seedRow(overrides: Partial<TfaRow> = {}) {
  store.state.row = {
    userId: 'user-1',
    secret: SECRET,
    enabled: false,
    lastUsedToken: null,
    backupCodes: null,
    ...overrides,
  };
}

function req(body: unknown) {
  return new NextRequest('http://localhost:3000/api/auth/2fa', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'vitest' },
    body: JSON.stringify(body),
  });
}

describe('A01-004: consumo atómico TOTP nas rotas 2FA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seedRow();
  });

  it('action=verify: código válido activa, gera backup codes e consome o token', async () => {
    const code = await generateMFAOTP(SECRET);
    const res = await post2fa(req({ action: 'verify', code }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.backupCodes).toHaveLength(10);
    expect(store.state.row?.enabled).toBe(true);
    expect(store.state.row?.lastUsedToken).toBe(code);
    expect(JSON.parse(store.state.row?.backupCodes ?? '[]')).toHaveLength(10);
  });

  it('action=verify: replay do mesmo código → 400 e backup codes intactos', async () => {
    const code = await generateMFAOTP(SECRET);
    const first = await post2fa(req({ action: 'verify', code }));
    expect(first.status).toBe(200);
    const savedCodes = store.state.row?.backupCodes;

    const replay = await post2fa(req({ action: 'verify', code }));
    expect(replay.status).toBe(400);
    expect(store.state.row?.backupCodes).toBe(savedCodes);
  });

  it('action=verify: concorrência com o mesmo código → exactamente um sucesso', async () => {
    const code = await generateMFAOTP(SECRET);
    const [a, b] = await Promise.all([
      post2fa(req({ action: 'verify', code })),
      post2fa(req({ action: 'verify', code })),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 400]);
    expect(store.state.row?.enabled).toBe(true);
    expect(store.state.row?.lastUsedToken).toBe(code);
  });

  it('action=verify: código inválido → 400 e estado inalterado', async () => {
    const res = await post2fa(req({ action: 'verify', code: '000000' }));
    expect(res.status).toBe(400);
    expect(store.state.row?.enabled).toBe(false);
    expect(store.state.row?.lastUsedToken).toBeNull();
  });

  it('action=disable: código fresco desactiva uma vez; replay do mesmo código falha', async () => {
    seedRow({ enabled: true });
    const code = await generateMFAOTP(SECRET);

    const res = await post2fa(req({ action: 'disable', code }));
    expect(res.status).toBe(200);
    expect(store.state.row?.enabled).toBe(false);

    const replay = await post2fa(req({ action: 'disable', code }));
    expect(replay.status).toBe(400);
    expect(store.state.row?.enabled).toBe(false);
  });

  it('action=disable: código já consumido (ex.: usado no login) não desactiva', async () => {
    const code = await generateMFAOTP(SECRET);
    seedRow({ enabled: true, lastUsedToken: code });

    const res = await post2fa(req({ action: 'disable', code }));
    expect(res.status).toBe(400);
    expect(store.state.row?.enabled).toBe(true);
  });

  it('action=disable: sem código → 400', async () => {
    seedRow({ enabled: true });
    const res = await post2fa(req({ action: 'disable' }));
    expect(res.status).toBe(400);
    expect(store.state.row?.enabled).toBe(true);
  });

  it('action=setup: factor activo sem código actual → 400 e segredo intacto (A01-003)', async () => {
    seedRow({ enabled: true });

    const res = await post2fa(req({ action: 'setup' }));
    expect(res.status).toBe(400);
    expect(store.state.row?.secret).toBe(SECRET);
    expect(store.state.row?.enabled).toBe(true);
  });

  it('action=setup: factor activo com código errado → 400 e segredo intacto', async () => {
    seedRow({ enabled: true });

    const res = await post2fa(req({ action: 'setup', code: '000000' }));
    expect(res.status).toBe(400);
    expect(store.state.row?.secret).toBe(SECRET);
    expect(store.state.row?.enabled).toBe(true);
  });

  it('action=setup: factor activo com código já consumido → 400', async () => {
    const code = await generateMFAOTP(SECRET);
    seedRow({ enabled: true, lastUsedToken: code });

    const res = await post2fa(req({ action: 'setup', code }));
    expect(res.status).toBe(400);
    expect(store.state.row?.secret).toBe(SECRET);
    expect(store.state.row?.enabled).toBe(true);
  });

  it('action=setup: factor activo com código fresco válido → substitui o segredo (enabled:false até verificar)', async () => {
    seedRow({ enabled: true });
    const code = await generateMFAOTP(SECRET);

    const res = await post2fa(req({ action: 'setup', code }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.secret).not.toBe(SECRET);
    expect(store.state.row?.secret).toBe(body.secret);
    expect(store.state.row?.enabled).toBe(false);
    expect(store.state.row?.lastUsedToken).toBe(code);
  });

  it('action=setup: sem factor activo mantém o enrolamento inicial sem código', async () => {
    const res = await post2fa(req({ action: 'setup' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.qrCode).toBeTruthy();
    expect(store.state.row?.enabled).toBe(false);
  });

  it('POST /api/auth/mfa/verify: token válido activa uma vez; replay → 400', async () => {
    const token = await generateMFAOTP(SECRET);
    const first = await postMfaVerify(req({ token }));
    expect(first.status).toBe(200);
    expect(store.state.row?.enabled).toBe(true);
    expect(store.state.row?.lastUsedToken).toBe(token);

    const replay = await postMfaVerify(req({ token }));
    expect(replay.status).toBe(400);
  });
});
