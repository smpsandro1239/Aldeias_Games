import { afterEach, describe, expect, it, vi } from 'vitest';
import * as bcrypt from 'bcryptjs';
import { passwordSchema } from '@/lib/validations';
import { DEFAULT_TEST_SEED_PASSWORD, getSeedUserPassword, SEED_BCRYPT_COST } from '@/lib/seed-credentials';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('seed user password policy', () => {
  it('uses a deterministic test password accepted by the application policy', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('SEED_USER_PASSWORD', '');
    expect(getSeedUserPassword()).toBe(DEFAULT_TEST_SEED_PASSWORD);
    expect(passwordSchema.safeParse(getSeedUserPassword()).success).toBe(true);
  });

  it('hashes the seed password with bcrypt cost 12 and authenticates it', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const password = getSeedUserPassword();
    const hash = await bcrypt.hash(password, SEED_BCRYPT_COST);
    expect(hash).toMatch(/^\\$2[aby]\\$12\\$/);
    expect(await bcrypt.compare(password, hash)).toBe(true);
  });

  it('rejects invalid configured passwords', () => {
    vi.stubEnv('SEED_USER_PASSWORD', '123456');
    expect(() => getSeedUserPassword()).toThrow('não cumpre a política');
  });

  it('fails closed in production when no explicit password is configured', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_TEST', '');
    vi.stubEnv('SEED_USER_PASSWORD', '');
    expect(() => getSeedUserPassword()).toThrow('SEED_USER_PASSWORD é obrigatório');
  });

  it('accepts a policy-compliant explicit production password', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SEED_USER_PASSWORD', 'ProductionSeed#2026Strong');
    expect(getSeedUserPassword()).toBe('ProductionSeed#2026Strong');
  });
});
