const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:./dev.db' } } });
const fetch = require('node-fetch');

async function main() {
  // Login as super_admin
  const adminEmail = 'admin@aldeias.pt';
  const adminPassword = '123456';
  const loginRes = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword })
  });
  const loginJson = await loginRes.json();
  if (!loginRes.ok) {
    console.error('Login failed:', loginJson);
    process.exit(1);
  }
  const cookies = loginRes.headers.get('set-cookie') || '';
  // Extract auth cookie
  const authCookie = cookies.split('; ').find(c => c.startsWith('auth-token='));
  if (!authCookie) {
    console.error('No auth cookie');
    process.exit(1);
  }
  const csrfToken = await (async () => {
    const csrfRes = await fetch('http://localhost:3000/api/csrf', {
      headers: { 'Cookie': `auth-token=${authCookie}` }
    });
    const csrfJson = await csrfRes.json();
    return csrfJson.csrfToken;
  })();

  // Create game in Evento B (cmxyosate000j288swu0jn0lh)
  const eventId = 'cmxyosate000j288swu0jn0lh';
  const payload = {
    nome: 'QA-Cross-Tenant-B',
    tipo: 'rifa',
    preco: 100,
    stockInicial: 1,
    configuracao: JSON.stringify({
      dataSorteio: '2026-12-30',
      horaSorteio: '21:30',
      localSorteio: 'Aldeia B',
      numeroInicial: 1,
      numeroFinal: 1,
      ativo: true
    })
  };
  const createRes = await fetch(`http://localhost:3000/api/jogos`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-csrf-token': csrfToken,
      'Cookie': `auth-token=${authCookie}`
    },
    body: JSON.stringify(payload)
  });
  const createJson = await createRes.json();
  if (!createRes.ok) {
    console.error('Create failed:', createJson);
    process.exit(1);
  }
  console.log('Game created:', createJson);
  const gameId = createJson.data.id;
  // Now check audit logs
  const logsRes = await fetch('http://localhost:3000/api/admin/audit-logs', {
    headers: { 'Cookie': `auth-token=${authCookie}` }
  });
  const logsJson = await logsRes.json();
  console.log('Audit logs:', logsJson);
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });