# Auditoria de variáveis de ambiente — 2026-12-29

**Estado global:** PASS (inventário executado com evidência); GAPs de configuração identificados abaixo.

## Metodologia

- Repositório: `C:\Users\smpsa\Aldeias_Games`, branch `main`, `origin/main` em `e840302bf8ff6e5bdfc123cd9b1e4231036293b5` no início da auditoria.
- Código analisado: `src/`, `scripts/`, `prisma/` com extensões `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, excluindo `node_modules`, `__tests__`, `*.test.*` e `*.spec.*`.
- Padrões de referência: `process.env.NOME`, `process.env['NOME']`, `process.env["NOME"]`, `import.meta.env.NOME`. Foi também verificado `process.env[variavel]` (consulta dinâmica em `src/app/api/health/route.ts:19-20` para `JWT_SECRET` e `DATABASE_URL`).
- Ficheiros env locais: apenas nomes de chaves extraídos de `.env` e `.env.local`; valores nunca foram lidos, impressos nem incluídos neste documento. Confirmado que `local.env` não existe.
- GitHub Actions: nomes extraídos de `.github/workflows/*.yml` (`secrets.*`, `env.*`, `vars.*`), da API de secrets/variables do repositório e da API de environments. Apenas nomes; valores nunca consultados.
- Vercel: `vercel env ls --json` do projeto ligado `.vercel/project.json` (`projectName: aldeiasgame`), extraindo apenas `key`, `type` e `target`. Valores nunca impressos nem guardados.
- Nenhum valor sensível foi escrito em ficheiros, logs ou commits desta auditoria.

## Resumo executivo

| Item | Contagem |
|---|---:|
| Variáveis distintas referenciadas no código | 79 |
| Chaves definidas em `.env` | 47 |
| Chaves definidas em `.env.local` | 8 |
| Chaves definidas em `.env.example` | 51 |
| GitHub repo secrets definidos | 9 |
| GitHub environment secrets definidos | 0 |
| GitHub repo variables definidos | 0 |
| Nomes distintos em `secrets.*` nos workflows | 14 (inclui `GITHUB_TOKEN` automático; exclui falso positivo `secrets.outputs`) |
| Nomes distintos em `env.*` nos workflows | 1 (`DATABASE_URL`) |
| Nomes distintos em `vars.*` nos workflows | 6 |
| Chaves distintas em Vercel (15 entradas por ambiente) | 13 |

## 2a. Variáveis referenciadas no código (79)

A matriz completa está na secção 2e. Lista completa dos 79 nomes:

`APPLE_CLIENT_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_REDIRECT_URI`, `APPLE_TEAM_ID`, `AWS_REGION`, `AWS_SNS_TOPIC_ARN`, `BASE_URL`, `BCRYPT_COST`, `BLOB_READ_WRITE_TOKEN`, `CRON_SECRET`, `CSRF_SECRET`, `DATABASE_URL`, `DEMO_ADMIN_EMAIL`, `DEMO_ALDEIA_ADMIN_EMAIL`, `DEMO_PHOTOGRAPHER_EMAIL`, `DEMO_PLAYER_EMAIL`, `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD_HASH`, `DEMO_VENDEDOR_EMAIL`, `E2E_MFA_SECRET`, `E2E_TEST`, `ENABLE_DEMO_USERS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `JWT_COOKIE_MAX_AGE`, `JWT_EXPIRES_IN`, `JWT_SECRET`, `LOTTERY_CUTOFF_MINUTES`, `LOTTERY_DRAW_TIME_CET`, `MAX_FAILED_ATTEMPTS`, `MBWAY_API_KEY`, `MBWAY_API_URL`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_SANDBOX`, `MBWAY_WEBHOOK_SECRET`, `NEXTAUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_SEED_USER_PASSWORD`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_RUNTIME`, `NODE_ENV`, `R2_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_PUBLIC_URL`, `R2_SECRET_KEY`, `S3_ACCESS_KEY`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_SECRET_KEY`, `SEED_LEDGER_EMAILS`, `SEED_LEDGER_RECONCILE_ALLOW`, `SEED_LEDGER_TEST`, `SEED_TOKEN`, `SEED_USER_PASSWORD`, `SENTRY_DSN`, `SMS_PROVIDER`, `SMTP_FROM`, `SMTP_HOST`, `SMTP_PASS`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TRUSTED_PROXY_DEPTH`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`.

## 2b. Variáveis definidas localmente (apenas nomes)

### `.env` — 47 chaves

`APPLE_CLIENT_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_REDIRECT_URI`, `APPLE_TEAM_ID`, `AWS_ACCESS_KEY_ID`, `AWS_REGION`, `AWS_SECRET_ACCESS_KEY`, `AWS_SNS_TOPIC_ARN`, `CONTEXT7_API_KEY`, `DATABASE_URL`, `GITHUB_PAT`, `GITHUB_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `JWT_SECRET`, `MBWAY_API_KEY`, `MBWAY_API_URL`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_SANDBOX`, `MBWAY_WEBHOOK_SECRET`, `NEON_API_KEY`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_SENTRY_DSN`, `NODE_ENV`, `OPENROUTER_API_KEY`, `SMS_PROVIDER`, `SMTP_FROM`, `SMTP_HOST`, `SMTP_PASS`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TOTP_ENCRYPTION_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL`, `VERCEL_TOKEN`.

### `.env.local` — 8 chaves

`CONTEXT7_API_KEY`, `CRON_SECRET`, `DATABASE_URL`, `GITHUB_TOKEN`, `JWT_SECRET`, `NEON_API_KEY`, `TOTP_ENCRYPTION_KEY`, `VERCEL_OIDC_TOKEN`.

Confirmado: `.env` e `.env.local` existem; `local.env` não existe.

## 2c. GitHub Actions (apenas nomes)

### Secrets referenciados nos workflows (`secrets.*`) — 14

`AGE_PRIVATE_KEY`, `BLOB_READ_WRITE_TOKEN`, `DATABASE_URL_UNPOOLED`, `GITHUB_TOKEN`, `HC_DRILL_PING_URL`, `HC_PING_URL`, `NEON_TEST_DATABASE_URL_UNPOOLED`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN`.

Nota: `secrets.outputs` encontrado por regex em `.github/workflows/ci.yml:643` é um falso positivo (`steps.stripe_secrets.outputs.available`), não uma variável secreta.

### Secrets existentes no repositório (API GitHub) — 9

`BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, `DATABASE_URL`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TOTP_ENCRYPTION_KEY`, `VERCEL_TOKEN`.

Environment secrets existentes nos 8 environments (`Preview`, `Preview – aldeias_games`, `Preview – aldeias-games-lgqw`, `Preview – aldeiasgame`, `Production`, `Production – aldeias_games`, `Production – aldeias-games-lgqw`, `Production – aldeiasgame`): **nenhum**.

### Secrets referenciados nos workflows mas ausentes do repositório — GAP (9)

`AGE_PRIVATE_KEY`, `DATABASE_URL_UNPOOLED`, `HC_DRILL_PING_URL`, `HC_PING_URL`, `NEON_TEST_DATABASE_URL_UNPOOLED`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

(`GITHUB_TOKEN` é o token automático do GitHub Actions, não precisa de secret manual.)

### Variáveis de repositório (`vars.*`)

Referenciadas nos workflows: `AGE_PUBLIC_KEY`, `BACKUP_ENABLED`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `RESTORE_DRILL_ENABLED`.

Definidas no repositório (API GitHub / `gh variable list`): **nenhuma** — GAP para os workflows de backup/restore.

### `env.*` referenciados nos workflows

`env.DATABASE_URL` (apenas 1 referência direta via expressão).

### Chaves definidas em blocos `env:` nos workflows (nomes)

`AGE_PRIVATE_KEY`, `AGE_PUBLIC_KEY`, `BACKUP_ENABLED`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`, `BLOB_READ_WRITE_TOKEN`, `BUILD`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `E2E_MFA_SECRET`, `E2E_TEST`, `EXPECTED_SHA`, `F4_S2_STRIPE_REAL_TESTS`, `GH_TOKEN`, `GITHUB_RUN_ID`, `GITHUB_TOKEN`, `HC_DRILL_PING_URL`, `HC_PING_URL`, `JWT_SECRET`, `LINT`, `MIGRATION_NAME`, `NEON_TEST_DATABASE_URL_UNPOOLED`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL`, `NEXTAUTH_URL`, `NODE_ENV`, `PASSWORD_RESET_MIGRATION`, `PGHOST`, `PGPASSWORD`, `PGPORT`, `PGUSER`, `PLAYWRIGHT`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, `POSTGRES_USER`, `PREPARE_OUTCOME`, `PROJECT_ID`, `PSQL_URL`, `R2_ACCESS_KEY_ID`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_SECRET_ACCESS_KEY`, `RESTORE_DATABASE_URL`, `RESTORE_DRILL_ENABLED`, `SEED_LEDGER_TEST`, `SHADOW_DATABASE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TEAM_ID`, `TYPECHECK`, `UNIT_TESTS`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN`, `VITEST_POSTGRES`, `VITEST_REAL_DB`.

## 2d. Vercel (nomes apenas)

Projeto ligado: `aldeiasgame` (`.vercel/project.json`; `projectId` e `orgId` presentes, valores não reproduzidos). Fonte: `vercel env ls --json` (CLI autenticado 65.11.0). 13 chaves distintas em 15 entradas:

| Nome | Ambientes | Tipo Vercel |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | production, preview | sensitive |
| `BLOB_STORE_ID` | production, preview | plain |
| `BLOB_WEBHOOK_PUBLIC_KEY` | production, preview | plain |
| `CRON_SECRET` | production | sensitive |
| `DATABASE_URL` | development, preview, production | encrypted |
| `GOOGLE_CLIENT_ID` | production | sensitive |
| `GOOGLE_CLIENT_SECRET` | production | sensitive |
| `GOOGLE_REDIRECT_URI` | production | sensitive |
| `JWT_SECRET` | production; development, preview | sensitive (prod), encrypted (dev/preview) |
| `NEXT_PUBLIC_APP_URL` | development, preview, production | encrypted |
| `NODE_ENV` | development, preview, production | encrypted |
| `SEED_USER_PASSWORD` | production | sensitive |
| `TOTP_ENCRYPTION_KEY` | production; preview, development | sensitive (prod), encrypted (preview/dev) |

Observações Vercel:
- `BLOB_STORE_ID` e `BLOB_WEBHOOK_PUBLIC_KEY` não são referenciadas diretamente no código analisado (provável integração Vercel Blob).
- `TOTP_ENCRYPTION_KEY` está definida em `.env`, `.env.local`, GitHub Secrets, Vercel e workflows, mas **não existe qualquer referência `process.env.TOTP_ENCRYPTION_KEY` no código** (`src/`, `scripts/`, `prisma/`). Ver recomendação.

## 2e. Matriz de variáveis por referência de código

Legenda: `sim`/`não` = presença em ficheiros/plataformas; `Tipo`: Obrigatória, Condicional (funcionalidade), Opcional (fallback/default), Runtime (plataforma), Script/Teste; `Ambiente`: onde é aplicável. Referências `a.ts:linha` abreviadas; múltiplas ocorrências indicadas com contagem entre parênteses quando extensas.

| Variável | Ref. código (ficheiro:linha) | .env | .env.local | GH Secret | Vercel | Tipo | Fallback existente | Ambiente |
|---|---|---|---|---:|---:|---|---|---|---|
| APPLE_CLIENT_ID | src/app/api/auth/apple/route.ts:8 (+7) | sim | não | não | não | Condicional (Apple OAuth) | não | Prod (se Apple ativo) |
| APPLE_KEY_ID | src/app/api/auth/apple/route.ts:22 (+3) | sim | não | não | não | Condicional (Apple OAuth) | não | Prod |
| APPLE_PRIVATE_KEY | src/app/api/auth/apple/route.ts:26 (+3) | sim | não | não | não | Condicional (Apple OAuth) | não | Prod |
| APPLE_REDIRECT_URI | src/app/api/auth/apple/route.ts:32 | sim | não | não | não | Condicional (Apple OAuth) | não | Prod |
| APPLE_TEAM_ID | src/app/api/auth/apple/route.ts:16 (+3) | sim | não | não | não | Condicional (Apple OAuth) | não | Prod |
| AWS_REGION | src/lib/sms.ts:74 | sim | não | não | não | Condicional (SMS aws-sns) | não | Prod (se SMS aws-sns) |
| AWS_SNS_TOPIC_ARN | src/lib/sms.ts:77 | sim | não | não | não | Condicional (SMS aws-sns) | não | Prod (se SMS aws-sns) |
| BASE_URL | scripts/test-rate-limit.mjs:15 (+2) | não | não | não | não | Script/Teste | `http://localhost:3000` (e URL vercel no script rate-limit) | Dev/CI |
| BCRYPT_COST | src/lib/auth.ts:110 | não | não | não | não | Opcional | `12` (`??`) | Todos |
| BLOB_READ_WRITE_TOKEN | src/lib/storage.ts:18 (+3) | não | não | sim | sim | Condicional (Blob) | não (controla Blob; fallback local sem token) | Prod/Preview |
| CRON_SECRET | src/lib/cron-auth.ts:25 (+2) | não | sim | não | sim | Condicional (Cron) | não — fail-closed | Prod/Cron |
| CSRF_SECRET | src/lib/csrf.ts:4 | não | não | não | não | Opcional | `JWT_SECRET` | Todos |
| DATABASE_URL | Prisma implícito; src/app/api/health/route.ts:19-20; scripts/refactor-money/1bc.ts:51 (+2) | sim | sim | sim | sim | Obrigatória | não | Todos |
| DEMO_ADMIN_EMAIL | src/app/api/auth/login/route.ts:45 | não | não | não | não | Condicional (demo) | não | Dev (ENABLE_DEMO_USERS) |
| DEMO_ALDEIA_ADMIN_EMAIL | src/app/api/auth/login/route.ts:46 | não | não | não | não | Condicional (demo) | não | Dev |
| DEMO_PHOTOGRAPHER_EMAIL | src/app/api/auth/login/route.ts:47 | não | não | não | não | Condicional (demo) | `DEMO_VENDEDOR_EMAIL` (alternativa) | Dev |
| DEMO_PLAYER_EMAIL | src/app/api/auth/login/route.ts:48 | não | não | não | não | Condicional (demo) | `DEMO_USER_EMAIL` (alternativa) | Dev |
| DEMO_USER_EMAIL | src/app/api/auth/login/route.ts:48 | não | não | não | não | Condicional (demo) | não | Dev |
| DEMO_USER_PASSWORD_HASH | src/app/api/auth/login/route.ts:43 | não | não | não | não | Condicional (demo) | não | Dev |
| DEMO_VENDEDOR_EMAIL | src/app/api/auth/login/route.ts:47 | não | não | não | não | Condicional (demo) | não | Dev |
| E2E_MFA_SECRET | prisma/seed-full.ts:137 | não | não | não | não | Script/Teste | não | CI/E2E (`E2E_TEST=1`) |
| E2E_TEST | prisma/seed-full.ts:136; src/lib/rate-limit.ts:90; src/lib/seed-credentials.ts:9 | não | não | não | não | Script/Teste | não (`=== '1'`) | CI/E2E |
| ENABLE_DEMO_USERS | src/app/api/auth/login/route.ts:27 | não | não | não | não | Condicional (demo) | não (`=== 'true'`) | Dev |
| GOOGLE_CLIENT_ID | src/app/api/auth/google/callback/route.ts:9 (+4) | sim | não | não | sim | Condicional (Google OAuth) | não | Prod |
| GOOGLE_CLIENT_SECRET | src/app/api/auth/google/callback/route.ts:10 (+2) | sim | não | não | sim | Condicional (Google OAuth) | não | Prod |
| GOOGLE_REDIRECT_URI | src/app/api/auth/google/callback/route.ts:12; src/app/api/auth/google/route.ts:37 | sim | não | não | sim | Condicional (Google OAuth) | `${request.nextUrl.origin}/api/auth/google/callback` (rota auth) | Prod |
| JWT_COOKIE_MAX_AGE | src/lib/auth.ts:16 | não | não | não | não | Opcional | `15 * 60` (`??`) | Todos |
| JWT_EXPIRES_IN | src/lib/auth.ts:24 | não | não | não | não | Opcional | `'15m'` (`\|\|`) | Todos |
| JWT_SECRET | src/lib/auth.ts:30-31; src/lib/csrf.ts:4; src/proxy.ts:155 | sim | sim | sim | sim | Obrigatória | não (validação lança erro) | Todos |
| LOTTERY_CUTOFF_MINUTES | src/lib/lottery-time-utils.ts:84,134 | não | não | não | não | Opcional | `5` (`\|\|`) | Todos |
| LOTTERY_DRAW_TIME_CET | src/lib/lottery-time-utils.ts:83,133 | não | não | não | não | Opcional | `'21:00'` (`\|\|`) | Todos |
| MAX_FAILED_ATTEMPTS | src/lib/lockout.ts:11 | não | não | não | não | Opcional | `5` (`??`) | Todos |
| MBWAY_API_KEY | src/lib/mbway.ts:19; src/app/api/health/route.ts:31 | sim | não | não | não | Condicional (MB Way) | `''` (`\|\|`) | Prod (se MB Way ativo) |
| MBWAY_API_URL | src/lib/mbway.ts:18 | sim | não | não | não | Condicional (MB Way) | `''` (`\|\|`) | Prod (se MB Way ativo) |
| MBWAY_ENTITY_CODE | src/lib/mbway.ts:21 | sim | não | não | não | Condicional (MB Way) | `''` (`\|\|`) | Prod (se MB Way ativo) |
| MBWAY_ENTITY_PHONE | src/lib/mbway.ts:20 | sim | não | não | não | Condicional (MB Way) | `''` (`\|\|`) | Prod (se MB Way ativo) |
| MBWAY_SANDBOX | src/lib/mbway.ts:22 | sim | não | não | não | Condicional (MB Way) | `false` (`=== 'true'`) | Prod/Dev |
| MBWAY_WEBHOOK_SECRET | src/app/api/mbway/webhook/route.ts:36 | sim | não | não | não | Condicional (MB Way) | não — fail-closed | Prod (se MB Way ativo) |
| NEXTAUTH_SECRET | src/lib/auth-options.ts:97 | sim | não | não | não | Condicional (legado/NextAuth) | não | Todos |
| NEXT_PUBLIC_APP_URL | src/app/api/auth/forgot-password/route.ts:60; reset-password:52; planos/upgrade:50-51; +3 | sim | não | sim | sim | Condicional/Obrigatória em prod | `http://localhost:3000` em 3 pontos; sem fallback em forgot/reset/planos | Prod/Dev |
| NEXT_PUBLIC_BASE_URL | src/app/api/pagamentos/stripe/route.ts:273-274; pagamentos/mbway:307; src/app/layout.tsx:44 | sim | não | não | não | Condicional (pagamentos/metadata) | Sem fallback nas rotas de pagamento; metadata usa `VERCEL_URL` ou `https://aldeiasgames.pt` | Prod |
| NEXT_PUBLIC_SEED_USER_PASSWORD | src/app/page.tsx:363,373,384,395,406 | não | não | não | não | Script/Teste (UI dev) | `''` (`\|\|`) | Dev (bloqueado em prod) |
| NEXT_PUBLIC_SENTRY_DSN | src/components/sentry-init.tsx:8-10; src/instrument.ts:12; stripe/webhook:133 | sim | não | não | não | Opcional (Sentry) | não (desativo se ausente) | Todos |
| NEXT_RUNTIME | src/instrument.ts:11 | não | não | não | não | Runtime (Next.js) | não | Todos |
| NODE_ENV | src/lib/auth.ts:13 (+46) | sim | não | não | sim | Runtime/Plataforma | não (definido por Node/Next/Vercel) | Todos |
| R2_ACCESS_KEY | src/lib/storage.ts:11 | não | não | não | não | Condicional (storage R2/S3) | alternativo a `S3_ACCESS_KEY` | Prod (se storage) |
| R2_BUCKET | src/lib/storage.ts:9 | não | não | não | não | Condicional (storage R2/S3) | alternativo a `S3_BUCKET` | Prod (se storage) |
| R2_ENDPOINT | src/lib/storage.ts:10 | não | não | não | não | Condicional (storage R2/S3) | alternativo a `S3_ENDPOINT` | Prod (se storage) |
| R2_PUBLIC_URL | src/lib/storage.ts:13 | não | não | não | não | Condicional (storage R2/S3) | alternativo a `S3_PUBLIC_URL` | Prod (se storage) |
| R2_SECRET_KEY | src/lib/storage.ts:12 | não | não | não | não | Condicional (storage R2/S3) | alternativo a `S3_SECRET_KEY` | Prod (se storage) |
| S3_ACCESS_KEY | src/lib/storage.ts:11 | não | não | não | não | Condicional (storage R2/S3) | `R2_ACCESS_KEY` (`\|\|`) | Prod (se storage) |
| S3_BUCKET | src/lib/storage.ts:9 | não | não | não | não | Condicional (storage R2/S3) | `R2_BUCKET` (`\|\|`) | Prod (se storage) |
| S3_ENDPOINT | src/lib/storage.ts:10 | não | não | não | não | Condicional (storage R2/S3) | `R2_ENDPOINT` (`\|\|`) | Prod (se storage) |
| S3_PUBLIC_URL | src/lib/storage.ts:13 | não | não | não | não | Condicional (storage R2/S3) | `R2_PUBLIC_URL` (`\|\|`) | Prod (se storage) |
| S3_SECRET_KEY | src/lib/storage.ts:12 | não | não | não | não | Condicional (storage R2/S3) | `R2_SECRET_KEY` (`\|\|`) | Prod (se storage) |
| SEED_LEDGER_EMAILS | scripts/reconcile-seed-ledger.ts:21 | não | não | não | não | Script/Teste | `SEED_EMAILS.join(',')` (`??`) | CI/Script |
| SEED_LEDGER_RECONCILE_ALLOW | scripts/reconcile-seed-ledger.ts:38 | não | não | não | não | Script/Teste | não (`!== '1'` aborta) | CI/Script |
| SEED_LEDGER_TEST | scripts/test-seed-ledger.ts:25 | não | não | não | não | Script/Teste | não (`!== '1'` aborta) | CI/Teste |
| SEED_TOKEN | src/app/api/seed/route.ts:65 | não | não | não | não | Condicional (bootstrap dev) | não (requer super_admin se ausente) | Dev |
| SEED_USER_PASSWORD | src/lib/seed-credentials.ts:8; scripts/test-2fa.mjs:80; test-payment.mjs:22 | não | não | não | sim | Condicional/obrigatória em prod p/ seed | password de teste por omissão fora de prod/`E2E_TEST=1` | Prod (Vercel)/seed |
| SENTRY_DSN | src/instrument.ts:12; src/app/api/stripe/webhook/route.ts:133 | não | não | não | não | Opcional (Sentry) | `NEXT_PUBLIC_SENTRY_DSN` (`\|\|`) | Todos |
| SMS_PROVIDER | src/lib/sms.ts:22 | sim | não | não | não | Condicional (SMS) | não (desativa/avisa se ausente) | Prod (se SMS) |
| SMTP_FROM | src/lib/email.ts:51 | sim | não | não | não | Condicional (email) | `DEFAULT_FROM_EMAIL` (`\|\|`) | Prod (se email) |
| SMTP_HOST | src/lib/email.ts:10,16; health:32 | sim | não | não | não | Condicional (email) | não (não envia se ausente) | Prod (se email) |
| SMTP_PASS | src/lib/email.ts:21 | sim | não | não | não | Condicional (email) | não | Prod (se email) |
| SMTP_PORT | src/lib/email.ts:17 | sim | não | não | não | Opcional | `587` (`\|\|`) | Prod (se email) |
| SMTP_SECURE | src/lib/email.ts:18 | sim | não | não | não | Opcional | `false` (`=== 'true'`) | Prod (se email) |
| SMTP_USER | src/lib/email.ts:20 | sim | não | não | não | Condicional (email) | não | Prod (se email) |
| STRIPE_SECRET_KEY | src/lib/stripe.ts:8; health:30 | sim | não | sim | não | Condicional (Stripe) | `'sk_test_placeholder'` fora de prod; lança erro em prod se ausente | Prod |
| STRIPE_WEBHOOK_SECRET | src/app/api/stripe/webhook/route.ts:26 | sim | não | sim | não | Condicional (Stripe webhook) | não — 500 fail-closed | Prod |
| TRUSTED_PROXY_DEPTH | src/lib/rate-limit.ts:61 | não | não | não | não | Opcional | `'1'` (`\|\|`) | Prod |
| TWILIO_ACCOUNT_SID | src/lib/sms.ts:55 | sim | não | não | não | Condicional (SMS twilio) | não | Prod (se SMS twilio) |
| TWILIO_AUTH_TOKEN | src/lib/sms.ts:56 | sim | não | não | não | Condicional (SMS twilio) | não | Prod (se SMS twilio) |
| TWILIO_PHONE_NUMBER | src/lib/sms.ts:61 | sim | não | não | não | Condicional (SMS twilio) | não | Prod (se SMS twilio) |
| VAPID_PRIVATE_KEY | src/app/api/push/vapid-keys/route.ts:8,17 | não | não | não | não | Condicional (push) | chave de teste literal no código (insegura) | Prod (se push) |
| VAPID_PUBLIC_KEY | src/app/api/push/vapid-keys/route.ts:7,16 | não | não | não | não | Condicional (push) | chave de teste literal no código (insegura) | Prod (se push) |
| VERCEL | scripts/refactor-money/1bc.ts:47 | não | não | não | não | Runtime/Script | não | Vercel/CI |
| VERCEL_ENV | scripts/refactor-money/1bc.ts:47 | não | não | não | não | Runtime/Script | não | Vercel/CI |
| VERCEL_URL | src/app/layout.tsx:57 | não | não | não | não | Runtime (Vercel) | `https://aldeiasgames.pt` (fallback final do metadataBase) | Vercel/Prod |

## 2f. Variáveis em falta

### Usadas no código, ausentes de `.env` (44)

`BASE_URL`, `BCRYPT_COST`, `BLOB_READ_WRITE_TOKEN`, `CRON_SECRET`, `CSRF_SECRET`, `DEMO_ADMIN_EMAIL`, `DEMO_ALDEIA_ADMIN_EMAIL`, `DEMO_PHOTOGRAPHER_EMAIL`, `DEMO_PLAYER_EMAIL`, `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD_HASH`, `DEMO_VENDEDOR_EMAIL`, `E2E_MFA_SECRET`, `E2E_TEST`, `ENABLE_DEMO_USERS`, `JWT_COOKIE_MAX_AGE`, `JWT_EXPIRES_IN`, `LOTTERY_CUTOFF_MINUTES`, `LOTTERY_DRAW_TIME_CET`, `MAX_FAILED_ATTEMPTS`, `NEXT_PUBLIC_SEED_USER_PASSWORD`, `NEXT_RUNTIME`, `R2_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_PUBLIC_URL`, `R2_SECRET_KEY`, `S3_ACCESS_KEY`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_SECRET_KEY`, `SEED_LEDGER_EMAILS`, `SEED_LEDGER_RECONCILE_ALLOW`, `SEED_LEDGER_TEST`, `SEED_TOKEN`, `SEED_USER_PASSWORD`, `SENTRY_DSN`, `TRUSTED_PROXY_DEPTH`, `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`.

Destas, apenas `CRON_SECRET` está em `.env.local`; 43 não estão em nenhum dos dois ficheiros locais.

### Usadas no código, ausentes de `.env`, `.env.local`, GitHub Secrets e Vercel (41)

`BASE_URL`, `BCRYPT_COST`, `CSRF_SECRET`, `DEMO_ADMIN_EMAIL`, `DEMO_ALDEIA_ADMIN_EMAIL`, `DEMO_PHOTOGRAPHER_EMAIL`, `DEMO_PLAYER_EMAIL`, `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD_HASH`, `DEMO_VENDEDOR_EMAIL`, `E2E_MFA_SECRET`, `E2E_TEST`, `ENABLE_DEMO_USERS`, `JWT_COOKIE_MAX_AGE`, `JWT_EXPIRES_IN`, `LOTTERY_CUTOFF_MINUTES`, `LOTTERY_DRAW_TIME_CET`, `MAX_FAILED_ATTEMPTS`, `NEXT_PUBLIC_SEED_USER_PASSWORD`, `NEXT_RUNTIME`, `R2_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_PUBLIC_URL`, `R2_SECRET_KEY`, `S3_ACCESS_KEY`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_SECRET_KEY`, `SEED_LEDGER_EMAILS`, `SEED_LEDGER_RECONCILE_ALLOW`, `SEED_LEDGER_TEST`, `SEED_TOKEN`, `SENTRY_DSN`, `TRUSTED_PROXY_DEPTH`, `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`.

Nota: a maioria tem fallback/default, é opcional, de teste/script ou fornecida pela plataforma (`NEXT_RUNTIME`, `VERCEL*`). As exceções com impacto funcional potencial em produção são as variáveis de storage (`R2_*`/`S3_*`), push (`VAPID_*`) e Sentry (`SENTRY_DSN` sem fallback efetivo se `NEXT_PUBLIC_SENTRY_DSN` também faltar).

### GAPs de produção observados na Vercel (não listadas em `vercel env ls`)

- Pagamentos: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_BASE_URL`, todo o bloco `MBWAY_*` (`MBWAY_API_KEY`, `MBWAY_API_URL`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_SANDBOX`, `MBWAY_WEBHOOK_SECRET`).
- Email/SMS: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMS_PROVIDER`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `AWS_REGION`, `AWS_SNS_TOPIC_ARN`.
- OAuth/legado: bloco `APPLE_*` (5), `NEXTAUTH_SECRET`.
- Observabilidade: `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`.
- Storage/push: `R2_*`, `S3_*`, `VAPID_*` (condicionais; podem ser intencionalmente não configuradas).

## Variáveis órfãs (definidas mas não referenciadas no código analisado)

### `.env` sem referência em `src/`/`scripts/`/`prisma/` (12)

`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `CONTEXT7_API_KEY`, `GITHUB_PAT`, `GITHUB_TOKEN`, `NEON_API_KEY`, `NEXTAUTH_URL`, `OPENROUTER_API_KEY`, `TOTP_ENCRYPTION_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL`, `VERCEL_TOKEN`.

Nuance: `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` são consumidas implicitamente pelo SDK AWS e pelos scripts `scripts/backup/*.sh`/workflows; `GITHUB_TOKEN`, `NEXTAUTH_URL` e `VERCEL_TOKEN` são usados em workflows; `UPSTASH_*` aparecem em scripts de setup shell; `TOTP_ENCRYPTION_KEY` aparece em workflows/Vercel mas não no código da aplicação; `CONTEXT7_API_KEY`, `GITHUB_PAT`, `NEON_API_KEY`, `OPENROUTER_API_KEY` não têm qualquer referência encontrada no repositório.

### `.env.local` sem referência no código (5)

`CONTEXT7_API_KEY`, `GITHUB_TOKEN`, `NEON_API_KEY`, `TOTP_ENCRYPTION_KEY`, `VERCEL_OIDC_TOKEN`.

### Vercel sem referência direta no código (3)

`BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY`, `TOTP_ENCRYPTION_KEY`.

### GitHub repo secrets sem referência direta no código (3)

`BLOB_STORE_ID`, `TOTP_ENCRYPTION_KEY`, `VERCEL_TOKEN`.

## Recomendações

1. **Revisar `TOTP_ENCRYPTION_KEY`**: está configurada em `.env`, `.env.local`, GitHub Secrets, Vercel e workflows, mas não é lida por `process.env` em `src/`, `scripts/` ou `prisma/`. Confirmar se é configuração morta/legado ou se falta a leitura no código de MFA; alinhar código e infraestrutura.
2. **Confirmar variáveis de pagamentos em produção na Vercel**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` e `NEXT_PUBLIC_BASE_URL` (e bloco `MBWAY_*` se MB Way estiver ativo) não aparecem em `vercel env ls`; sem elas os respetivos fluxos falham fail-closed/geram URLs inválidas.
3. **Alinhar nomes R2 entre código e workflows**: o código usa `R2_ACCESS_KEY`/`R2_SECRET_KEY`; os workflows/secrets usam `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`. Uniformizar ou mapear explicitamente.
4. **Definir os GitHub `vars`/secrets em falta para backup/restore**: 6 `vars.*` (`AGE_PUBLIC_KEY`, `BACKUP_ENABLED`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `RESTORE_DRILL_ENABLED`) e 9 secrets referenciados nos workflows não existem no repositório nem em environments.
5. **Atualizar `.env.example`**: faltam várias variáveis usadas no código (incluindo defaults de auth/rate-limit, R2/S3, VAPID, Sentry, seeds, E2E) e sobram nomes antigos de demo (`DEMO_CLIENT1_EMAIL`, `DEMO_CLIENT2_EMAIL`) sem correspondência no código atual (`DEMO_ALDEIA_ADMIN_EMAIL`, `DEMO_PLAYER_EMAIL`, `DEMO_USER_EMAIL`, `DEMO_VENDEDOR_EMAIL`).
6. **Remover ou substituir fallback inseguro de VAPID**: `src/app/api/push/vapid-keys/route.ts` devolve chaves de teste literais quando `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` faltam; em produção deve falhar/fechar ou exigir configuração.
7. **Configurar observabilidade em produção**: `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN` existem apenas em `.env`, não na Vercel.
8. **Confirmar `NEXTAUTH_SECRET`**: presente apenas em `.env` e usado em `src/lib/auth-options.ts:97`; se o caminho NextAuth/MFA depender dele em produção, adicionar à Vercel.
9. **Revisar `CRON_SECRET`**: existe em `.env.local` e Vercel production, mas não em `.env` nem em GitHub Secrets; garantir que todos os ambientes que invocam crons têm o segredo.
10. **Não adicionar valores a este documento**: futuras auditorias devem manter apenas nomes de chaves e referências de código.
