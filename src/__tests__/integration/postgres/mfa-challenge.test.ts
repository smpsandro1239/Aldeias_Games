// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';
import { prisma } from '@/lib/db';
import { completeMfaChallenge } from '@/lib/mfa-challenge';
import { generateMFASecret } from '@/lib/mfa';

const cryptoPlugin = new NobleCryptoPlugin();
const base32Plugin = new ScureBase32Plugin();
let sequence = 0;

async function scenario(stage: 'verify' | 'setup') {
  sequence += 1;
  const userId = `mfa-pg-${process.pid}-${sequence}`;
  const jti = crypto.randomBytes(24).toString('hex');
  const secret = generateMFASecret();
  await prisma.user.create({
    data: {
      id: userId,
      email: `${userId}@test.invalid`,
      password: 'not-used-in-this-test',
      nome: 'MFA PostgreSQL Test',
      role: 'super_admin',
      emailVerificado: true,
    },
  });
  await prisma.twoFactorAuth.create({
    data: {
      userId,
      secret,
      enabled: stage === 'verify',
      lastUsedToken: null,
      backupCodes: stage === 'verify'
        ? JSON.stringify([
            crypto.createHash('sha256').update('ABCD2345').digest('hex'),
            crypto.createHash('sha256').update('EFGH2345').digest('hex'),
          ])
        : null,
    },
  });
  await prisma.rateLimit.create({
    data: {
      key: `mfa-challenge:${jti}`,
      count: 1,
      expiresAt: new Date(Date.now() + 300_000),
    },
  });
  return { userId, jti, secret };
}

async function totp(secret: string) {
  return new TOTP({ secret, crypto: cryptoPlugin, base32: base32Plugin }).generate();
}

describe.skipIf(!process.env.DATABASE_URL?.startsWith('postgresql://'))('PostgreSQL 16 — atomicidade do desafio e factor MFA', () => {
  beforeAll(async () => { await prisma.$connect(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it('não consome o desafio quando o factor é inválido', async () => {
    const s = await scenario('verify');
    const result = await completeMfaChallenge({ ...s, stage: 'verify', code: '000000' });
    expect(result.status).toBe('invalid');
    expect(await prisma.rateLimit.findUnique({ where: { key: `mfa-challenge:${s.jti}` } })).not.toBeNull();
    expect((await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } }))?.lastUsedToken).toBeNull();
  });

  it('aceita apenas uma das duas submissões simultâneas do mesmo TOTP', async () => {
    const s = await scenario('verify');
    const code = await totp(s.secret);
    const results = await Promise.all([
      completeMfaChallenge({ ...s, stage: 'verify', code }),
      completeMfaChallenge({ ...s, stage: 'verify', code }),
    ]);
    expect(results.filter((r) => r.status === 'success')).toHaveLength(1);
    expect(await prisma.rateLimit.findUnique({ where: { key: `mfa-challenge:${s.jti}` } })).toBeNull();
    expect((await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } }))?.lastUsedToken).toBe(code);
  });

  it('aceita apenas um dos dois backup codes submetidos em simultâneo', async () => {
    const s = await scenario('verify');
    const results = await Promise.all([
      completeMfaChallenge({ ...s, stage: 'verify', code: 'ABCD2345' }),
      completeMfaChallenge({ ...s, stage: 'verify', code: 'EFGH2345' }),
    ]);
    expect(results.filter((r) => r.status === 'success')).toHaveLength(1);
    expect(await prisma.rateLimit.findUnique({ where: { key: `mfa-challenge:${s.jti}` } })).toBeNull();
    const state = await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } });
    const hashes: string[] = JSON.parse(state?.backupCodes || '[]');
    expect(hashes).toHaveLength(1);
  });

  it('serializa TOTP e backup code concorrentes: só um desafio e um factor são consumidos', async () => {
    const s = await scenario('verify');
    const code = await totp(s.secret);
    const results = await Promise.all([
      completeMfaChallenge({ ...s, stage: 'verify', code }),
      completeMfaChallenge({ ...s, stage: 'verify', code: 'ABCD2345' }),
    ]);
    expect(results.filter((r) => r.status === 'success')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'challenge_used')).toHaveLength(1);

    const state = await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } });
    const totpConsumed = Boolean(state?.lastUsedToken);
    const hashes: string[] = JSON.parse(state?.backupCodes || '[]');
    const backupConsumed = !hashes.includes(crypto.createHash('sha256').update('ABCD2345').digest('hex'));
    expect(Number(totpConsumed) + Number(backupConsumed)).toBe(1);
    expect(await prisma.rateLimit.findUnique({ where: { key: `mfa-challenge:${s.jti}` } })).toBeNull();
  });

  it('activa MFA e grava hashes de backup codes atomicamente', async () => {
    const s = await scenario('setup');
    const result = await completeMfaChallenge({ ...s, stage: 'setup', code: await totp(s.secret) });
    expect(result.status).toBe('success');
    if (result.status !== 'success') return;
    expect(result.backupCodes).toHaveLength(10);
    const state = await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } });
    expect(state?.enabled).toBe(true);
    const hashes: string[] = JSON.parse(state?.backupCodes || '[]');
    expect(hashes).toHaveLength(10);
    expect(hashes.every((hash) => hash.length === 64)).toBe(true);
    expect(result.backupCodes?.some((plain) => hashes.includes(crypto.createHash('sha256').update(plain).digest('hex')))).toBe(true);
    expect(await prisma.rateLimit.findUnique({ where: { key: `mfa-challenge:${s.jti}` } })).toBeNull();
  });

  it('faz rollback da configuração se o desafio já tiver sido consumido', async () => {
    const s = await scenario('setup');
    await prisma.rateLimit.delete({ where: { key: `mfa-challenge:${s.jti}` } });
    const result = await completeMfaChallenge({ ...s, stage: 'setup', code: await totp(s.secret) });
    expect(result.status).toBe('challenge_used');
    const state = await prisma.twoFactorAuth.findUnique({ where: { userId: s.userId } });
    expect(state?.enabled).toBe(false);
    expect(state?.lastUsedToken).toBeNull();
    expect(state?.backupCodes).toBeNull();
  });
});
