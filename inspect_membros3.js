const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('http://localhost:3000/');
  await page.waitForLoadState('networkidle');
  await page.click('button:has-text("Aceitar Todos")').catch(() => {});
  await page.click('button:has-text("ENTRAR")').catch(() => {});
  await page.fill('input[placeholder="teu@email.com"]', 'admin-a-p0-13-1797942907964-40kv84@audit.test');
  await page.fill('input[placeholder="••••••••"]', '123456');
  await page.click('button:has-text("Entrar")').catch(() => {});
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  if (page.url().includes('/mfa')) {
    await page.fill('input[placeholder="Código"]', process.argv[2] || '660488');
    await page.click('button:has-text("Validar e iniciar sessão")').catch(() => {});
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
  }
  await page.goto('http://localhost:3000/aldeia/cmxyosakn0000288sphov7fj7?tab=members');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  const res = await page.evaluate(async () => {
    const r = await fetch('/api/aldeias/cmxyosakn0000288sphov7fj7/membros', { credentials: 'include' });
    const json = await r.json();
    return { status: r.status, json };
  });
  console.log('=== MEMBROS API ===');
  console.log(JSON.stringify(res, null, 2));
  await browser.close();
})();