import { test, expect } from '@playwright/test';
import { loginAdmin } from './helpers/auth';

test.describe('Verificação Pública de Raspadinhas', () => {
  test('compra raspadinha e verifica o hash na página pública', async ({ page, request }) => {
    // A base de dados é semeada pelo passo dedicado da CI.
    // Login administrativo inclui a validação do segundo factor.
    const loginData = await loginAdmin(request);
    expect(loginData.token).toBeTruthy();

    await page.context().addCookies([loginData.cookie]);
    await page.goto('/', { timeout: 120000, waitUntil: 'domcontentloaded' });
    await page.evaluate((token) => {
      localStorage.setItem('token', token);
    }, loginData.token);

    // Warm-up das rotas de verificação (dev: evita ChunkLoadError por Fast Refresh concorrente)
    await page.goto('/verificar', { timeout: 120000, waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Verificar Participação')).toBeVisible({ timeout: 60000 });

    // 2. Encontrar jogo raspadinha ativo
    const jogosRes = await page.request.get('/api/jogos?ativos=true', {
      headers: {
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    expect(jogosRes.ok(), `jogos falhou: ${await jogosRes.text()}`).toBeTruthy();
    const jogosData = await jogosRes.json();
    const lista = jogosData.data || [];
    const jogo = lista.find((j) => j.tipo === 'raspadinha');
    expect(jogo, 'deve existir uma raspadinha ativa (seed)').toBeTruthy();

    // 3. Comprar raspadinha com saldo via API (Bearer dispensa CSRF do proxy)
    const partRes = await page.request.post('/api/participacoes', {
      headers: {
        Authorization: `Bearer ${loginData.token}`,
        'Idempotency-Key': `e2e-public-verification-${globalThis.crypto.randomUUID()}`,
      },
      data: {
        jogoId: jogo.id,
        metodoPagamento: 'saldo',
        quantidade: 1,
        dadosParticipacao: {},
        // A compra é executada por um operador administrativo; a raspadinha
        // POS tem de ficar associada a um jogador distinto do operador.
        dadosCliente: { nome: 'Cliente E2E', email: `cliente-verificacao-${globalThis.crypto.randomUUID()}@example.test` },
      },
    });
    expect(partRes.ok(), `participação deve ser criada (${await partRes.text()})`).toBeTruthy();
    const partData = await partRes.json();
    const participacao = partData.participacao || partData.data;
    const hash = participacao?.hashRaspe || participacao?.hashParticipacao;
    expect(hash, 'participação deve devolver hash').toBeTruthy();

    // 4. Página pública de verificação (redireciona de /verificar-raspadinha → /verificar)
    await page.goto(`/verificar-raspadinha?hash=${encodeURIComponent(hash)}`, {
      timeout: 30000,
      waitUntil: 'domcontentloaded',
    });
    await expect(page).toHaveURL(/(\/verificar-raspadinha|\/verificar)(\?|$)/, { timeout: 15000 });
    await expect(page.getByText('Verificar Participação')).toBeVisible({ timeout: 15000 });

    // 5. O hash autêntico é validado
    await expect(page.getByRole('heading', { name: 'Válida' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Hash válida. O resultado fica reservado até à revelação pelo jogador.')).toBeVisible({ timeout: 15000 });

    // 6. Hash adulterado → inválida / não corresponde
    const input = page.getByPlaceholder('Cole o hash da participação...');
    const tampered = hash.slice(0, -1) + (hash.endsWith('a') ? 'b' : 'a');
    await input.fill(tampered);
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page.getByText('Inválida')).toBeVisible({ timeout: 15000 });

    // 7. Hash desconhecido → participação não encontrada
    await input.fill('hash-inexistente-xyz');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page.getByText(/não encontrada/i)).toBeVisible({ timeout: 15000 });
  }, { timeout: 180000 });
});
