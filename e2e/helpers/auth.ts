import type { APIRequestContext } from '@playwright/test';
import { TOTP } from 'otplib';
import { NobleCryptoPlugin } from '@otplib/plugin-crypto-noble';
import { ScureBase32Plugin } from '@otplib/plugin-base32-scure';
import { getSeedUserPassword } from '../../src/lib/seed-credentials';

export const SEED_E2E_PASSWORD = getSeedUserPassword();

const E2E_MFA_SECRET =
  process.env.E2E_MFA_SECRET || 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const cryptoPlugin = new NobleCryptoPlugin();
const base32Plugin = new ScureBase32Plugin();

async function waitForFreshTotpWindow(): Promise<void> {
  const remaining = 30_000 - (Date.now() % 30_000);
  await new Promise((resolve) => setTimeout(resolve, remaining + 500));
}

async function generateTotp(secret: string): Promise<string> {
  return new TOTP({
    secret,
    crypto: cryptoPlugin,
    base32: base32Plugin,
  }).generate();
}

export async function loginAs(
  request: APIRequestContext,
  email: string,
  password = SEED_E2E_PASSWORD,
) {
  const loginResponse = await request.post('/api/auth/login', {
    data: { email, password },
  });
  if (!loginResponse.ok()) {
    throw new Error(`Login de ${email} falhou: ${await loginResponse.text()}`);
  }

  const loginData = await loginResponse.json();
  let user = loginData.user;

  if (loginData.requiresMfa) {
    let secret = E2E_MFA_SECRET;

    if (loginData.stage === 'setup') {
      const setupResponse = await request.get('/api/auth/mfa/challenge/setup');
      const setupData = await setupResponse.json();
      if (!setupResponse.ok() || typeof setupData.secret !== 'string') {
        throw new Error(`Setup MFA E2E falhou: ${JSON.stringify(setupData)}`);
      }
      secret = setupData.secret;
    } else if (loginData.stage === 'verify') {
      await waitForFreshTotpWindow();
    } else {
      throw new Error(`Etapa MFA inesperada: ${String(loginData.stage)}`);
    }

    const code = await generateTotp(secret);
    const verifyResponse = await request.post('/api/auth/mfa/challenge/verify', {
      data: { code },
    });
    const verifyData = await verifyResponse.json();
    if (!verifyResponse.ok()) {
      throw new Error(`Verificação MFA E2E falhou: ${JSON.stringify(verifyData)}`);
    }
    user = verifyData.user;
  }

  const state = await request.storageState();
  const authCookie = state.cookies.find((cookie) =>
    cookie.name === '__Host-auth-token' || cookie.name === 'auth-token'
  );
  if (!authCookie?.value) {
    throw new Error('O login não emitiu o cookie HttpOnly de sessão.');
  }

  return { token: authCookie.value, user, cookie: authCookie };
}

export async function loginAdmin(request: APIRequestContext) {
  return loginAs(request, 'admin@aldeias.pt');
}
