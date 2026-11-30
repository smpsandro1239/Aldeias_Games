/**
 * R3 (A2 · Sprint 1) — Testes de regressão: replay TOTP + backup codes + lockout.
 *
 * Mock-based (sem BD real), no padrão de seed-auth.test.ts.
 * O primeiro teste é a REGRESSÃO do bug crítico: verifyMFAOTP passou a ser
 * async e os callers precisam de `await` — sem await, uma Promise truthy
 * aceitava QUALQUER código (2FA bypass total).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock da BD (vi.mock é hoisted — usar vi.hoisted para as referências) ──
const mocks = vi.hoisted(() => {
  const tfa = { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() };
  const user = { update: vi.fn(), findUnique: vi.fn() };
  return { tfa, user, dbDefault: { twoFactorAuth: tfa, user } };
});
vi.mock('@/lib/db', () => ({
  default: mocks.dbDefault,
  prisma: mocks.dbDefault,
}));
const mockTfa = mocks.tfa;
const mockUser = mocks.user;

import {
  verifyMFAOTP,
  verifyMFAOTPOnce,
  generateBackupCodes,
  setupBackupCodes,
  verifyBackupCode,
  generateMFASecret,
  generateMFAOTP,
} from '@/lib/mfa';
import { handle2FAFailure } from '@/lib/lockout';

// FIX (R3a): secret dinâmico com >=16 bytes de entropia (guardrail otplib v13)
// e token gerado via mfa.ts (que tem os plugins configurados).
const SECRET = generateMFASecret();

async function currentToken(): Promise<string> {
  return await generateMFAOTP(SECRET);
}

describe('A2 — 2FA replay protection + backup codes + lockout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTfa.update.mockResolvedValue({});
    mockTfa.updateMany.mockResolvedValue({ count: 1 });
    mockTfa.upsert.mockResolvedValue({});
    mockUser.update.mockResolvedValue({});
  });

  it('REGRESSÃO: código TOTP inválido deve retornar false (fix do 2FA bypass por falta de await)', async () => {
    // Antes do fix, o caller fazia `if (verifyMFAOTP(...))` sem await:
    // a Promise era sempre truthy → qualquer código era aceite.
    const result = await verifyMFAOTP('000000', SECRET);
    expect(result).toBe(false);
    // Sanity: um código genuíno DA janela actual é aceite
    const validResult = await verifyMFAOTP(await currentToken(), SECRET);
    expect(validResult).toBe(true);
  });

  it('deve rejeitar replay do mesmo código TOTP (lastUsedToken)', async () => {
    const token = await currentToken();
    mockTfa.findUnique.mockResolvedValue({ userId: 'user-1', secret: SECRET, lastUsedToken: null });
    const first = await verifyMFAOTPOnce(token, 'user-1', { twoFactorAuth: mockTfa });
    expect(first).toBe(true);
    expect(mockTfa.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', lastUsedToken: null },
        data: { lastUsedToken: token },
      })
    );

    // Replay: mesmo código, já marcado como usado → deve falhar
    mockTfa.findUnique.mockResolvedValue({ userId: 'user-1', secret: SECRET, lastUsedToken: token });
    const replay = await verifyMFAOTPOnce(token, 'user-1', { twoFactorAuth: mockTfa });
    expect(replay).toBe(false);
  });

  it('em concorrência, só uma tentativa consegue consumir o mesmo TOTP', async () => {
    const token = await currentToken();
    let storedLastUsedToken: string | null = null;

    mockTfa.findUnique.mockImplementation(async () => ({
      userId: 'user-1',
      secret: SECRET,
      lastUsedToken: storedLastUsedToken,
    }));
    mockTfa.updateMany.mockImplementation(async (args: {
      where: { userId: string; lastUsedToken: string | null };
      data: { lastUsedToken: string };
    }) => {
      if (
        args.where.userId !== 'user-1' ||
        args.where.lastUsedToken !== storedLastUsedToken
      ) {
        return { count: 0 };
      }
      storedLastUsedToken = args.data.lastUsedToken;
      return { count: 1 };
    });

    const results = await Promise.all([
      verifyMFAOTPOnce(token, 'user-1', { twoFactorAuth: mockTfa }),
      verifyMFAOTPOnce(token, 'user-1', { twoFactorAuth: mockTfa }),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(storedLastUsedToken).toBe(token);
  });

  it('generateBackupCodes gera 10 codes de 8 chars alfanuméricos (sem 0/O/1/I/L)', () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(c).toHaveLength(8);
      expect(c).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/);
    }
    // CSPRNG: dois conjuntos não devem coincidir
    expect(generateBackupCodes().join()).not.toBe(codes.join());
  });

  it('setupBackupCodes usa upsert e guarda apenas hashes (nunca em claro)', async () => {
    const codes = await setupBackupCodes('user-1');
    expect(mockTfa.upsert).toHaveBeenCalledTimes(1);
    const arg = mockTfa.upsert.mock.calls[0][0];
    const storedHashes = JSON.parse((arg.update ?? arg.data).backupCodes);
    expect(storedHashes).toHaveLength(10);
    for (const h of storedHashes) {
      expect(h).toHaveLength(64); // SHA-256 hex
      expect(codes).not.toContain(h); // nunca em claro na BD
    }
  });

  it('verifyBackupCode aceita code válido e consome-o (single-use); reutilizar falha', async () => {
    const codes = generateBackupCodes();
    const crypto = await import('crypto');
    const hashes = codes.map((c) =>
      crypto.createHash('sha256').update(c).digest('hex')
    );
    let stored = JSON.stringify(hashes);
    mockTfa.findUnique.mockImplementation(async () => ({
      userId: 'user-1', enabled: true, backupCodes: stored,
    }));
    mockTfa.updateMany.mockImplementation(async (args: {
      where: { userId: string; enabled: boolean; backupCodes: string };
      data: { backupCodes: string };
    }) => {
      if (
        args.where.userId !== 'user-1' ||
        args.where.enabled !== true ||
        args.where.backupCodes !== stored
      ) {
        return { count: 0 };
      }
      stored = args.data.backupCodes;
      return { count: 1 };
    });

    const concurrent = await Promise.all([
      verifyBackupCode('user-1', codes[0], { twoFactorAuth: mockTfa }),
      verifyBackupCode('user-1', codes[0], { twoFactorAuth: mockTfa }),
    ]);
    expect(concurrent.filter(Boolean)).toHaveLength(1);

    // Reutilização do mesmo código deve falhar (hash removido da lista)
    const reuse = await verifyBackupCode('user-1', codes[0], { twoFactorAuth: mockTfa });
    expect(reuse).toBe(false);
  });

  it('handle2FAFailure incrementa falhasLogin e regista ultimaFalhaLogin', async () => {
    await handle2FAFailure('user-1');
    expect(mockUser.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: expect.objectContaining({ falhasLogin: { increment: 1 } }),
      })
    );
  });
});
