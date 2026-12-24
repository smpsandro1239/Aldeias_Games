const crypto = require('crypto');
const { NobleCryptoPlugin } = require('@otplib/plugin-crypto-noble');
const { ScureBase32Plugin } = require('@otplib/plugin-base32-scure');
const { TOTP } = require('otplib');

const secretB32 = 'YBTEXWKH4EWFMEYOLEIZ52IIDLS6U65M';
const t = new TOTP({ secret: secretB32, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

function cookieJar() {
  const jar = {};
  return {
    set(header) {
      if (!header) return;
      const parts = header.split(';')[0].split('=');
      if (parts.length === 2) jar[parts[0]] = parts[1];
    },
    header() {
      return Object.entries(jar).map(([k,v]) => `${k}=${v}`).join('; ');
    }
  };
}

async function main() {
  const jar = cookieJar();
  // Step 1: login
  const login = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@aldeias.pt', password: '123456' }),
    credentials: 'include'
  });
  const setCookie = login.headers.get('set-cookie') || '';
  setCookie.split(', ').forEach(h => jar.set(h));
  const body = await login.json();
  if (!login.ok) { console.error('LOGIN FAILED', body); return; }
  console.log('login status:', login.status);
  const mfaCookie = jar.__Secure_mfa_challenge;
  if (!mfaCookie) { console.error('no mfa challenge cookie'); return; }

  // Step 2: compute TOTP
  const code = await t.generate();
  console.log('TOTP code:', code);

  // Step 3: verify MFA
  const verify = await fetch('http://localhost:3000/api/auth/mfa/challenge/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': jar.header() },
    body: JSON.stringify({ code }),
    credentials: 'include'
  });
  const vBody = await verify.json();
  console.log('verify status:', verify.status, JSON.stringify(vBody).slice(0, 300));
  if (!verify.ok) return;
  const sc = verify.headers.get('set-cookie') || '';
  sc.split(', ').forEach(h => jar.set(h));
  const authToken = jar.__Host_auth_token;
  if (!authToken) { console.error('no auth token cookie'); return; }

  // Step 4: get CSRF token? Maybe not needed for POST /api/jogos if cookie-auth + x-csrf-token needed.
  // Step 5: create game in Evento B
  const payload = {
    nome: 'QA-Cross-Tenant-B',
    tipo: 'rifa',
    preco: 100,
    stockInicial: 1,
    configuracao: JSON.stringify({ dataSorteio: '2026-12-30', horaSorteio: '21:30', localSorteio: 'Aldeia B', numeroInicial: 1, numeroFinal: 1, ativo: true })
  };
  const create = await fetch('http://localhost:3000/api/jogos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': jar.header() },
    body: JSON.stringify(payload),
    credentials: 'include'
  });
  const cBody = await create.json();
  console.log('create status:', create.status, JSON.stringify(cBody).slice(0, 500));
  if (!create.ok) return;
  const gameId = cBody.data?.id || cBody.id;
  console.log('gameId:', gameId);

  // Step 6: GET audit logs
  const logs = await fetch('http://localhost:3000/api/admin/audit-logs', {
    headers: { 'Cookie': jar.header() },
    credentials: 'include'
  });
  const lBody = await logs.json();
  console.log('audit-logs status:', logs.status);
  console.log(JSON.stringify(lBody, null, 2).slice(0, 2000));
}
main().catch(e => { console.error(e); process.exit(1); });
