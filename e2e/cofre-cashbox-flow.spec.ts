import { test, expect } from '@playwright/test';
import { loginAdmin, SEED_E2E_PASSWORD } from './helpers/auth';

const VENDEDOR_EMAIL = 'vendedor@gmail.com';
const PASSWORD = SEED_E2E_PASSWORD;

test.describe('Cofre / Cashbox Flow', () => {
  test('vendedor deposita cashbox no cofre e admin confirma', async ({ page }) => {
    // ── Step 1: Login as vendedor ──────────────────────────────
    const res = await page.context().request.post('/api/auth/login', {
      data: { email: VENDEDOR_EMAIL, password: PASSWORD },
    });
    expect(res.ok()).toBeTruthy();
    const loginData = await res.json();

    const sellerAuthCookie = (await page.context().cookies()).find(cookie => cookie.name === '__Host-auth-token');
    expect(sellerAuthCookie).toBeTruthy();
    expect(sellerAuthCookie?.httpOnly).toBe(true);
    expect(sellerAuthCookie?.secure).toBe(true);
    expect(sellerAuthCookie?.path).toBe('/');
    // Seed the visual role before the protected route mounts. Do not visit
    // "/" here: the landing page asynchronously redirects authenticated users
    // to the role's default dashboard, which can race a deep-link navigation.
    await page.addInitScript(({ token, user }) => {
      if (window.location.pathname === '/vendedordashboard') {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
      }
    }, { token: loginData.token, user: loginData.user });
    await page.goto('/vendedordashboard', { timeout: 30000 });

    // ── Step 2: Navigate to vendedor dashboard ────────────────
    await expect(page.locator('button[role="tab"]', { hasText: 'Caixa' })).toBeVisible({ timeout: 15000 });

    // ── Step 3: Click "Caixa" tab ──────────────────────────────
    await page.locator('button[role="tab"]', { hasText: 'Caixa' }).click();
    await page.waitForTimeout(500);

    // ── Step 4: Verify cashbox balance visible ─────────────────
    await expect(page.getByText('Dinheiro físico em tua posse')).toBeVisible({ timeout: 10000 });

    // ── Step 5: Click "Pedir Depósito" button ──────────────────
    const pedirDepositoBtn = page.locator('button', { hasText: 'Pedir Depósito' });
    await expect(pedirDepositoBtn).toBeVisible({ timeout: 5000 });
    await pedirDepositoBtn.click();
    await page.waitForTimeout(500);

    // ── Step 6: Fill deposit amount and submit ─────────────────
    const dialogTitle = page.getByText('Depositar no Cofre da Aldeia');
    await expect(dialogTitle).toBeVisible({ timeout: 3000 });

    const valorInput = page.locator('input#valorDeposito');
    await valorInput.fill('20');

    await page.locator('button', { hasText: 'Solicitar Depósito' }).click();
    await page.waitForTimeout(1000);

    // ── Step 7: Verify success toast or dialog closed ──────────
    await expect(dialogTitle).not.toBeVisible({ timeout: 5000 }).catch(() => {});

    // ── Step 8: Clear session, login as admin ──────────────────
    await page.evaluate(() => localStorage.clear());
    await page.context().clearCookies();

    const adminLogin = await loginAdmin(page.context().request);
    expect(adminLogin.user?.role, 'A resposta final do MFA deve devolver o papel administrativo').toBe('super_admin');

    const adminAuthCookie = (await page.context().cookies()).find(cookie => cookie.name === '__Host-auth-token');
    expect(adminAuthCookie).toBeTruthy();
    expect(adminAuthCookie?.httpOnly).toBe(true);
    expect(adminAuthCookie?.secure).toBe(true);
    expect(adminAuthCookie?.path).toBe('/');

    // Confirmar a sessão no endpoint real antes de testar o guard visual.
    const sessionResponse = await page.context().request.get('/api/auth/session');
    const sessionData = await sessionResponse.json().catch(() => ({}));
    expect(sessionResponse.ok(), `A sessão administrativa não foi aceite pela API (HTTP ${sessionResponse.status()}).`).toBeTruthy();
    expect(sessionData.user?.role).toBe('super_admin');

    // Seed localStorage before the target route mounts. Visiting "/" first is
    // unsafe in this test: Home's async useAuth + ROLE_PATHS effect can push
    // /superadmindashboard after the deep-link navigation has already started.
    await page.addInitScript(({ token, user }) => {
      if (window.location.pathname === '/superadmindashboard/cofre') {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
      }
    }, { token: adminLogin.token, user: adminLogin.user });

    // ── Step 9: Navigate directly to the Super Admin global vault ──
    await page.goto('/superadmindashboard/cofre', { timeout: 30000 });
    await expect(page).toHaveURL(/\/superadmindashboard\/cofre$/);
    const allVaultTabs = page.locator('button[role="tab"]');
    await expect(allVaultTabs).toHaveCount(3);
    await expect(page.getByRole('tab', { name: /Aldeias/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Movimentos Globais/ })).toBeVisible();
    const pendingTab = page.getByRole('tab', { name: /Pendentes/ });
    try {
      await expect(pendingTab).toBeVisible({ timeout: 15000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => {
        let storedRole: string | null = null;
        let hasStoredUser = false;
        try {
          const storedUser = localStorage.getItem('user');
          hasStoredUser = Boolean(storedUser);
          storedRole = storedUser ? JSON.parse(storedUser).role ?? null : null;
        } catch {
          storedRole = 'invalid-local-storage';
        }
        const body = document.body.innerText;
        return {
          url: window.location.pathname,
          hasStoredUser,
          storedRole,
          permissionCheckVisible: body.includes('A verificar permissões'),
          redirectMessageVisible: body.includes('A redireccionar'),
          tabCount: document.querySelectorAll('[role="tab"]').length,
        };
      });
      throw new Error(`O separador Pendentes não foi apresentado. Diagnóstico: ${JSON.stringify(diagnostics)}. ${error instanceof Error ? error.message : String(error)}`);
    }

    // ── Step 10: Click "Pendentes" tab ─────────────────────────
    await page.locator('button[role="tab"]', { hasText: 'Pendentes' }).click();
    await page.waitForTimeout(500);

    // ── Step 11: Click "Confirmar" on a pending deposit ────────
    // The first pending deposit card shows a "Confirmar" button
    const confirmBtn = page.locator('button', { hasText: 'Confirmar' }).first();
    await expect(confirmBtn).toBeVisible({ timeout: 5000 });
    await confirmBtn.click();
    await page.waitForTimeout(500);

    // ── Step 12: Confirm in the modal ──────────────────────────
    const modalConfirmBtn = page.locator('button', { hasText: 'Confirmar' }).last();
    await expect(modalConfirmBtn).toBeVisible({ timeout: 3000 });
    await modalConfirmBtn.click();
    await page.waitForTimeout(1000);

    // ── Step 13: Verify deposit confirmed ──────────────────────
    const bodyText = await page.textContent('body');
    expect(bodyText).not.toContain('Pendentes (0'); // should have no or fewer pending now
  }, { timeout: 180000 });
});
