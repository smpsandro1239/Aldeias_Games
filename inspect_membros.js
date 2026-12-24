const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  // login as adminA quickly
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
  await page.goto('http://localhost:3000/aldeias/cmxyosakn0000288sphov7fj7/membros');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  const bodyText = await page.evaluate(() => document.body.innerText || '');
  console.log('=== BODY TEXT ===');
  console.log(bodyText);
  const buttons = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim()));
  console.log('=== BUTTONS ===');
  console.log(JSON.stringify(buttons, null, 2));
  await browser.close();
})();