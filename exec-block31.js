const { PrismaClient } = require('@prisma/client');
const { PrismaClientKnownRequestError } = require('@prisma/client');
const crypto = require('crypto');
const { NobleCryptoPlugin } = require('@otplib/plugin-crypto-noble');
const { ScureBase32Plugin } = require('@otplib/plugin-base32-scure');
const { TOTP } = require('otplib');

const prisma = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
const BASE = 'http://localhost:3000';
const results = {};

function jarFromHeader(header) {
  const jar = {};
  if (!header) return jar;
  header.split(',').forEach(h => {
    const kv = h.trim().split(';')[0].split('=');
    if (kv.length === 2) jar[kv[0]] = kv[1];
  });
  return jar;
}

async function cookieString(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function fetchWithJar(url, opts = {}, jar = {}) {
  const cookie = await cookieString(jar);
  const res = await fetch(url, {
    ...opts,
    headers: { ...opts.headers, 'Cookie': cookie },
    credentials: 'include',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  if (setCookie) {
    const jar2 = { ...jar };
    setCookie.split(',').forEach(h => {
      const kv = h.trim().split(';')[0].split('=');
      if (kv.length === 2) jar2[kv[0]] = kv[1];
    });
    return { res, jar: jar2 };
  }
  return { res, jar };
}

async function main() {
  // 1. AdminB login (should be direct, MFA off)
  const adminBEmails = [
    'admin-b-p0-13-1797942907964-40kv84@audit.test',
    'a3-a8-admin-b-a3-a8-poio-1797942828879-gl220q@audit.test',
    'admin-b-p0-13-1797942909228-gqmf3q@audit.test',
  ];
  let adminBJar = {};
  let adminBRes;
  for (const email of adminBEmails) {
    const { res, jar } = await fetchWithJar(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: '123456' }),
    });
    const json = await res.json();
    if (res.ok) { adminBRes = { email, json }; adminBJar = jar; console.log('adminB login OK:', email); break; }
    else { console.log('adminB login FAIL', email, JSON.stringify(json).slice(0, 200)); }
  }
  if (!adminBRes) { console.error('adminB login failed all emails'); process.exit(1); }
  results.adminB = { email: adminBRes.email, ...adminBRes.json };

  // Check mfa cookie (should be none since direct login)
  const authTokenB = adminBJar.__Host_auth_token;
  if (!authTokenB) { console.error('adminB missing auth token'); process.exit(1); }
  console.log('adminB auth token present:', !!authTokenB);

  // 2. Create Rifa game in Evento B
  const eventId = 'cmxyosate000j288swu0jn0lh';
  const payload = {
    nome: 'QA-Cross-Tenant-B',
    tipo: 'rifa',
    preco: 100,
    stockInicial: 1,
    eventoId: eventId,
    configuracao: JSON.stringify({
      dataSorteio: '2026-12-30',
      horaSorteio: '21:30',
      localSorteio: 'Aldeia B',
      numeroInicial: 1,
      numeroFinal: 1,
      ativo: true,
    }),
  };
  // Need CSRF token? route POST may require x-csrf-token via proxy. Try without first.
  const { res: createRes, jar: jar2 } = await fetchWithJar(`${BASE}/api/jogos`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, adminBJar);
  const createJson = await createRes.json();
  console.log('CREATE GAME status:', createRes.status, JSON.stringify(createJson).slice(0, 500));
  results.createGame = { status: createRes.status, body: createJson };
  if (!createRes.ok) {
    // maybe csrf needed: try extracting csrf token from meta? For curl we don't have HTML. Try include csrf header with dummy?
    console.error('CREATE GAME FAILED');
    process.exit(1);
  }
  const gameId = createJson.data?.id || createJson.id;
  console.log('GAME ID:', gameId);
  results.gameId = gameId;

  // 3. DB confirm
  const jogo = await prisma.jogo.findUnique({ where: { id: gameId } });
  results.dbJogo = { id: jogo.id, nome: jogo.nome, tipo: jogo.tipo, eventoId: jogo.eventoId, aldeiaId: jogo.aldeiaId, estado: jogo.estado, stockInicial: jogo.stockInicial };
  console.log('DB jogo:', JSON.stringify(results.dbJogo));

  // 4. AdminA cross-tenant tests
  // Login adminA (aldeia_admin, aldeia A, tfa enabled=true -> mfa challenge!)
  const adminAEmail = 'admin-a-p0-13-1797942907964-40kv84@audit.test';
  // Need TOTP for adminA. Find TFA secret
  const userAadmin = await prisma.user.findUnique({ where: { email: adminAEmail } });
  const tfaA = await prisma.twoFactorAuth.findUnique({ where: { userId: userAadmin.id } });
  const totpA = new TOTP({ secret: tfaA.secret, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });
  const codeA = await totpA.generate();
  console.log('adminA TOTP:', codeA);
  const { res: loginARes, jar: adminAJar } = await fetchWithJar(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminAEmail, password: '123456' }),
  });
  const loginAJson = await loginARes.json();
  console.log('adminA login status:', loginARes.status, JSON.stringify(loginAJson).slice(0, 200));
  if (!loginARes.ok) { console.error('adminA login failed'); process.exit(1); }
  // verify mfa
  const mfaChallengeCookie = adminAJar.__Secure_mfa_challenge;
  if (!mfaChallengeCookie) { console.error('adminA missing mfa challenge cookie'); process.exit(1); }
  const { res: verifyARes, jar: adminAJar2 } = await fetchWithJar(`${BASE}/api/auth/mfa/challenge/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: codeA }),
  }, adminAJar);
  const verifyAJson = await verifyARes.json();
  console.log('adminA MFA verify status:', verifyARes.status, JSON.stringify(verifyAJson).slice(0, 200));
  const adminAAuth = adminAJar2.__Host_auth_token;
  if (!adminAAuth) { console.error('adminA missing auth token'); process.exit(1); }

  // GET game B
  const gRes = await fetch(`${BASE}/api/jogos/${gameId}`, { headers: { Cookie: `auth-token=${adminAAuth}` } });
  const gJson = await gRes.json();
  console.log('GET game B from adminA:', gRes.status, JSON.stringify(gJson).slice(0, 300));
  results.getCrossTenant = { status: gRes.status, body: gJson };

  // PATCH game B
  const pRes = await fetch(`${BASE}/api/jogos/${gameId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: `auth-token=${adminAAuth}` },
    body: JSON.stringify({ nome: 'QA-Cross-Tenant-B-edited' }),
  });
  const pJson = await pRes.json();
  console.log('PATCH game B from adminA:', pRes.status, JSON.stringify(pJson).slice(0, 300));
  results.patchCrossTenant = { status: pRes.status, body: pJson };

  // POST participacao game B
  const poRes = await fetch(`${BASE}/api/participacoes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `auth-token=${adminAAuth}` },
    body: JSON.stringify({ jogoId: gameId }),
  });
  const poJson = await poRes.json();
  console.log('POST participacao game B from adminA:', poRes.status, JSON.stringify(poJson).slice(0, 300));
  results.postParticipacao = { status: poRes.status, body: poJson };

  console.log('\n=== RESULTS SUMMARY ===');
  console.log(JSON.stringify(results, null, 2));

  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });