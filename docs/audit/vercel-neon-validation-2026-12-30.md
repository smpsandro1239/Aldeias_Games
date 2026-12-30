# Validação Vercel/Neon — 2026-12-30


## Vercel


### Variáveis em produção (projeto `aldeiasgame`, ambiente `production`)


| Variável | Presente | Obrigatória | Notas |
|---|---|---|---|
| `DATABASE_URL` | ✓ | ✓ | presentes em development, preview e production |
| `JWT_SECRET` | ✓ | ✓ | production (sensitive); development/preview (encrypted) |
| `NEXT_PUBLIC_APP_URL` | ✓ | ✓ | development, preview e production |
| `TOTP_ENCRYPTION_KEY` | ✓ | ✓ | production (sensitive); preview/development (encrypted) |
| `CRON_SECRET` | ✓ | opcional | production |
| `GOOGLE_CLIENT_ID` | ✓ | opcional | production |
| `GOOGLE_CLIENT_SECRET` | ✓ | opcional | production |
| `GOOGLE_REDIRECT_URI` | ✓ | opcional | production |
| `SEED_USER_PASSWORD` | ✓ | opcional (seed) | production |
| `BLOB_READ_WRITE_TOKEN` | ✓ | opcional (Blob) | production e preview |
| `BLOB_STORE_ID` | ✓ | opcional (Blob) | production e preview |
| `BLOB_WEBHOOK_PUBLIC_KEY` | ✓ | opcional (Blob) | production e preview |
| `NODE_ENV` | ✓ | runtime (plataforma) | development, preview e production |

Total: 13 variáveis distintas presentes.


### GAPs identificados


| Variável | Obrigatória no template | Estado | Notas |
|---|---|---|---|
| `BASE_URL` | Obrigatória | ausente | usada apenas em scripts (dev/CI); não bloqueia runtime |
| `NEXT_PUBLIC_BASE_URL` | Obrigatória | ausente | usada em redirects Stripe/MBWay e metadata; há fallback parcial (`resolveMetadataBase`) |
| `DATABASE_URL_UNPOOLED` | Obrigatória | ausente | exigida por scripts de backup/preflight (Fase 2D) |
| `R2_ACCOUNT_ID` | Obrigatória para backup | ausente | Fase 2D |
| `R2_BUCKET` | Obrigatória para backup | ausente | Fase 2D |
| `R2_ACCESS_KEY_ID` | Obrigatória para backup | ausente | Fase 2D |
| `R2_SECRET_ACCESS_KEY` | Obrigatória para backup | ausente | Fase 2D |
| `AGE_PRIVATE_KEY` | Obrigatória para backup | ausente | Fase 2D |
| `AGE_PUBLIC_KEY` | Obrigatória para backup | ausente | Fase 2D |
| `BACKUP_ENABLED` | Obrigatória (default false) | ausente | Fase 2D |
| `RESTORE_DRILL_ENABLED` | Obrigatória (default false) | ausente | Fase 2D |
| `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS` | Obrigatória (allowlist) | ausente | Fase 2D |
| `NEXTAUTH_SECRET` | opcional (legacy) | ausente | não crítico |
| `VAPID_PUBLIC_KEY` | opcional | ausente | push notifications não configurado |
| `VAPID_PRIVATE_KEY` | opcional | ausente | push notifications não configurado |
| `STRIPE_SECRET_KEY` | condicional (Stripe) | ausente | Fase 2E (sandbox) |
| `STRIPE_WEBHOOK_SECRET` | condicional (Stripe) | ausente | Fase 2E (sandbox) |
| `MBWAY_API_KEY` | condicional (MB Way) | ausente | Fase 2E (sandbox) |


## Neon


- Endpoint: `ep-patient-haze-abnxdpma-pooler.eu-west-2.aws.neon.tech`
- Projeto: indeterminado (sem acesso MCP Neon neste sessão)
- Base de dados: `neondb`
- Tabelas (schema `public`): 56
- Migrations aplicadas: 13
- Ligação: OK (validada read-only com `DATABASE_URL` de produção; queries de contagem executadas com sucesso)


## Smoke test produção


| Página | HTTP | Resultado |
|---|---|---|
| `/` | 200 | PASS |
| `/jogos/rifa` | 200 | PASS |
| `/jogos/raspadinha-premium` | 200 | PASS |
| `/jogos/poio-da-vaca` | 200 | PASS |
| `/jogos/euromilhoes` | 200 | PASS |
| `/login` | 404 | N/A (rota não existia no smoke test); corrigido em adeda531 |
| `/api/jogos` | 200 | PASS (dados carregados) |
| `/api/health` | 200 | PASS (`status: healthy`) |


### Login admin

- Estado: BLOCKED (credenciais desconhecidas)
- Ação: necessário credencial para Fase 2E


### Screenshots

- Não capturados: o catálogo de ferramentas Playwright não estava disponível neste sessão.


## Correções aplicadas após smoke test


### adeda531 — restauro da rota /login
- Data: 2026-12-30
- Motivo: 6 links no código apontavam para `/login` (rota inexistente → 404)
- Sítios: `src/app/forgot-password/page.tsx:94`, `src/app/reset-password/page.tsx:80,102`, `src/components/profile-sessions-active.tsx:59,82`, `src/lib/api-client.ts:69`, `src/lib/auth-options.ts:36`, `src/proxy.ts:87`
- Solução: `src/app/login/page.tsx` (reexport de `../page` — renderiza a landing com o LoginModal acessível via botão "Entrar")
- Estado após correção: `/login` responde 200 (redeploy automático de `adeda531` confirmado; verificação em produção: HTTP 200)
- Nota: o login é via modal em toda a aplicação; `/login` é fallback para links que apontem para uma rota dedicada


## Conclusão Fase 2C


- Vercel env: 13 presentes / 13 em falta (GAPs documentados; algumas ausentes são opcionais/condicionais)
- Neon: OK (13 migrações, 56 tabelas)
- Produção responde (páginas e APIs públicas)
- Login admin: BLOCKED (credencial necessária)


Próximo: Fase 2D (backup R2) — requer credenciais R2 + AGE keypair
