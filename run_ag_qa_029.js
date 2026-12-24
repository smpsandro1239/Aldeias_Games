const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const adminPage = await adminContext.newPage();
  await adminPage.goto('http://localhost:3000/');
  await adminPage.waitForLoadState('networkidle');
  // dismiss cookie banner if present
  try {
    await adminPage.click('button:has-text("Aceitar Todos")', { timeout: 3000 }).catch(() => {});
  } catch(e) {}
  // click ENTRAR
  await adminPage.click('button:has-text("ENTRAR")', { timeout: 5000 }).catch(() => {});
  await adminPage.waitForLoadState('networkidle');
  await adminPage.waitForTimeout(500);
  // fill login form using placeholders
  await adminPage.fill('input[placeholder="teu@email.com"]', 'admin-a-p0-13-1797942907964-40kv84@audit.test');
  await adminPage.fill('input[placeholder="••••••••"]', '123456');
  await adminPage.click('button:has-text("Entrar")', { timeout: 5000 }).catch(() => {});
  await adminPage.waitForLoadState('networkidle');
  await adminPage.waitForTimeout(1000);
  // if MFA page
  if (adminPage.url().includes('/mfa')) {
    await adminPage.screenshot({ path: 'qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1300_mfa_adminA.png', fullPage: true });
    // fill MFA code from generated value
    const code = process.argv[2] || '537989';
    await adminPage.fill('input[placeholder="Código"]', code);
    await adminPage.click('button:has-text("Validar e iniciar sessão")', { timeout: 5000 }).catch(() => {});
    await adminPage.waitForLoadState('networkidle');
    await adminPage.waitForTimeout(1000);
  }
  await adminPage.screenshot({ path: 'qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1300_dashboard_adminA.png', fullPage: true });
  // navigate to members page for aldeia A
  await adminPage.goto('http://localhost:3000/aldeias/cmxyosakn0000288sphov7fj7/membros');
  await adminPage.waitForLoadState('networkidle');
  await adminPage.waitForTimeout(1000);
  await adminPage.screenshot({ path: 'qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1301_membros_before.png', fullPage: true });
  // find remove button for userA
  const removeButtons = await adminPage.$$('button');
  let removed = false;
  for (const btn of removeButtons) {
    const txt = (await btn.textContent() || '').trim();
    if (txt.includes('Remover') || txt.includes('Excluir')) {
      const rowText = await btn.evaluate(el => el.closest('tr')?.innerText || el.parentElement?.innerText || '');
      if (rowText.includes('user-a') || rowText.includes('User A')) {
        await btn.click();
        removed = true;
        break;
      }
    }
  }
  await adminPage.waitForTimeout(1500);
  await adminPage.screenshot({ path: 'qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1302_membros_after.png', fullPage: true });
  // userA reload
  const userContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const userPage = await userContext.newPage();
  await userPage.goto('http://localhost:3000/');
  await userPage.waitForLoadState('networkidle');
  await userPage.screenshot({ path: 'qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1303_userA_after_reload.png', fullPage: true });
  await browser.close();
  console.log(JSON.stringify({ removed }));
})();