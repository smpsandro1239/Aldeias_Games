import { passwordSchema } from './validations';

/** Credencial determinística exclusiva para utilizadores de teste. */
export const DEFAULT_TEST_SEED_PASSWORD = 'AldeiasGames#Seed2026!';
export const SEED_BCRYPT_COST = 12;

export function getSeedUserPassword(): string {
  const configured = process.env.SEED_USER_PASSWORD?.trim() || undefined;
  const allowedDefault = process.env.NODE_ENV !== 'production' || process.env.E2E_TEST === '1';
  const password = configured || (allowedDefault ? DEFAULT_TEST_SEED_PASSWORD : undefined);
  if (!password) throw new Error('SEED_USER_PASSWORD é obrigatório para executar seeds em produção.');
  if (!passwordSchema.safeParse(password).success) {
    throw new Error('SEED_USER_PASSWORD não cumpre a política de password da aplicação.');
  }
  return password;
}
