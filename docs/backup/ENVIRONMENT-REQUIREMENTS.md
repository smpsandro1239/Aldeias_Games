# Backup — Requisitos de Ambiente

**Data:** 2026-12-29
**Baseline:** `main` em `f9cb19d08b14cfd8e43cd88220c79ea3755945c9` (pós-Tarefa 2)
**Estado global:** `BLOCKED` — o código, workflows, scripts e documentação técnica existem, mas nenhuma variável de backup está configurada no GitHub. O backup agendado e o restore drill agendado estão desligados por ausência das flags `BACKUP_ENABLED` e `RESTORE_DRILL_ENABLED`. Nenhum workflow foi executado nesta auditoria.

## Contexto

O circuito de backup descrito em `docs/BACKUP_AND_RECOVERY.md` usa:

- PostgreSQL `pg_dump --format=custom` como artefacto primário, mais oito exports auxiliares CSV.gz.
- Cifragem `age` com a chave pública `AGE_PUBLIC_KEY`; a chave privada `AGE_PRIVATE_KEY` nunca é entregue ao workflow de backup.
- Upload verificado por SHA-256 para Cloudflare R2 em `backups/staging/<run-id>/`; após verificação, publicação em `backups/daily/<YYYY-MM-DD>/` com `manifest.json` v1.2 como marcador lógico.
- Retenção GFS apenas em cálculo/diagnóstico; o pruning destrutivo está desativado e bloqueado (BK-01/BK-01C). `GFS_PRUNE_ENABLED` não desbloqueia eliminação: o script regista `BLOCKED` e não apaga objetos.
- Restore drill que descarrega o manifesto daily válido mais recente, valida SHA-256, decifra com a chave privada `age`, restaura num PostgreSQL 16 efémero e valida as oito tabelas críticas e constraints FK.

Referências cruzadas:
- Auditoria global de variáveis de ambiente: `docs/audit/environment-audit-2026-12-29.md`.
- Referência técnica do circuito: `docs/BACKUP_AND_RECOVERY.md`.
- `docs/backup/` não existia antes deste documento.

Estado observado (nomes apenas; nenhum valor de variável ou segredo foi lido, impresso ou incluído):

- GitHub: 0 repository variables; 0 variables nos 8 environments; 9 repository secrets (`BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, `DATABASE_URL`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TOTP_ENCRYPTION_KEY`, `VERCEL_TOKEN`). Nenhum dos secrets de backup/age/healthchecks/Neon unpooled existe.
- Vercel (CLI autenticado, `vercel env ls --json` parseado apenas para nome/targets/tipo): 13 chaves distintas; nenhuma `R2_*`, `AGE_*`, `HC_*`, `BACKUP_ENABLED`, `RESTORE_DRILL_ENABLED`, `NEXTAUTH_SECRET` ou `VAPID_*`; `TOTP_ENCRYPTION_KEY` está presente. As variáveis de backup pertencem ao GitHub Actions/Cloudflare/Neon, não à Vercel.
- Local: `.env` e `.env.local` existem; `local.env` não existe. Nenhuma variável de backup está definida em `.env` ou `.env.local`.
- GitHub Actions: não foram executados nem ativados workflows de backup, restore drill, preflight ou pruning.

## Inventário de artefactos

### Workflows encontrados

| Ficheiro | Disparo | Guarda / condição | Função | Variáveis de ambiente referenciadas |
|---|---|---|---|---|
| `.github/workflows/database-backup.yml` | `schedule` diário `0 4 * * *` + `workflow_dispatch` | `vars.BACKUP_ENABLED == 'true' \|\| github.event_name == 'workflow_dispatch'` (linha 17) | Executa `scripts/backup/backup-database.sh` (linha 47); instala PostgreSQL client, age, AWS CLI e jq | Secrets (linhas 39, 43-45): `DATABASE_URL_UNPOOLED`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `HC_PING_URL`; Variables (linhas 40-42): `AGE_PUBLIC_KEY`, `R2_ACCOUNT_ID`, `R2_BUCKET`; `GITHUB_RUN_ID` é contexto automático (linha 46) |
| `.github/workflows/backup-operational-preflight.yml` | `workflow_dispatch` + `push` para `main` em paths `backup-operational-preflight.yml` e `scripts/backup/**` (linhas 4-9) | Sem guarda de flag; apenas diagnóstico read-only | Preflight operacional read-only: presença de vars/secrets (linhas 72-77), estado das flags (80-86), PostgreSQL apenas se host estiver na allowlist (100-123), round-trip `age` (127-139), leitura R2 (143-155), validação de formato dos URLs de monitorização sem HTTP (161-165), relatório JSON e artefacto (189-204). Não escreve nem altera flags | Env block linhas 25-37: Variables `AGE_PUBLIC_KEY`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `BACKUP_ENABLED`, `RESTORE_DRILL_ENABLED`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`; Secrets `DATABASE_URL_UNPOOLED`, `AGE_PRIVATE_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `HC_PING_URL`, `HC_DRILL_PING_URL`; linha 63 faz `unset` dos secrets no fim |
| `.github/workflows/backup-schema-gates.yml` | `push` em paths `prisma/schema.prisma`, `scripts/gen-postgres-schema.js`, `scripts/backup/**`, `.github/workflows/backup-schema-gates.yml` + `workflow_dispatch` (linhas 3-11) | Sem flag; serviço PostgreSQL 16 local efémero | Valida sintaxe bash (linha 50), testes GFS (52, 54), testes `r2-integrity` (57), schema PostgreSQL transitório (59-65), inventário físico crítico (67-82), `pg_export_snapshot` local (83-100) e contra Neon TEST se configurado (101-132); upload de evidências (133-143) | `DATABASE_URL` interno do serviço CI (linhas 65, 82, 100); `NEON_TEST_DATABASE_URL_UNPOOLED` (linha 104, opcional); `GITHUB_STEP_SUMMARY`/`GITHUB_RUN_ID` são contexto GitHub |
| `.github/workflows/restore-drill.yml` | `schedule` mensal `0 6 1 * *` + `workflow_dispatch` | `vars.RESTORE_DRILL_ENABLED == 'true' \|\| github.event_name == 'workflow_dispatch'` (linha 17) | Executa `scripts/backup/restore-drill.sh` (linha 59); publica relatório em R2 (linhas 68-80) | Env linhas 51-58: Variables `R2_ACCOUNT_ID`, `R2_BUCKET`; Secrets `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `AGE_PRIVATE_KEY`, `HC_DRILL_PING_URL`; linhas 72-75 repetem `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` para publicar o relatório; `GITHUB_RUN_ID` (57, 76) é contexto; `RESTORE_DATABASE_URL` (58) é serviço PostgreSQL 16 local do workflow |

Workflows excluídos do âmbito de backup (apesar de corresponderem ao filtro `restore`):
- `.github/workflows/restore-post-handler.yml` — restauração de emergência de ficheiro de código-fonte, não de base de dados.
- `.github/workflows/restore-stripe.yml` — restauração de emergência de rota de código-fonte, não de base de dados.

Não existe `.github/workflows/database-backup-encrypted-r2.yml` nem `scripts/preflight-operacional.sh`; os nomes reais são os listados acima.

### Scripts encontrados

| Ficheiro | Função | Variáveis / notas |
|---|---|---|
| `scripts/backup/backup-database.sh` | Dump custom + exports CSV.gz, cifragem age, verificação de upload staging/daily, manifesto v1.2, ping de sucesso | `required` linha 10: `DATABASE_URL_UNPOOLED`, `AGE_PUBLIC_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `HC_PING_URL`, `GITHUB_RUN_ID`. Deriva `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` de `R2_*` (linha 14) e endpoint de `R2_ACCOUNT_ID` (linha 16). `GFS_PRUNE_ENABLED` opcional (linhas 132-137), sempre não destrutivo. Ping `HC_PING_URL` apenas no sucesso (linha 140) |
| `scripts/backup/restore-drill.sh` | Descoberta do último manifesto v1.2, verificação SHA-256, decifragem age, restore PostgreSQL 16, validação de 8 tabelas/FKs, relatório e ping | `required` linha 49: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `AGE_PRIVATE_KEY`, `GITHUB_RUN_ID`, `RESTORE_DATABASE_URL`, `HC_DRILL_PING_URL`. `HC_DRILL_PING_URL` é obrigatória na linha 49 apesar de os pings nas linhas 28/30 terem guarda de vazio. `RESTORE_DATABASE_URL` é o PostgreSQL 16 efémero do workflow, não produção |
| `scripts/backup/r2-integrity.mjs` | Validador read-only de manifesto/objetos R2 (apenas `listObjectsV2`/`getObject`); `deletionAuthorized: false` | Sem leitura de `process.env`; recebe cliente/bucket/prefix injetados |
| `scripts/backup/gfs-retention.mjs` | Cálculo puro de retenção GFS | Sem leitura de `process.env` |
| `scripts/backup/gfs-prune-plan.mjs` | Plano de pruning e avaliação de segurança; nunca autoriza eliminação | Sem leitura de `process.env` |
| `scripts/backup/*.test.mjs` | Testes GFS e `r2-integrity` (executados no workflow de schema gates) | Sem variáveis de ambiente |

### Documentação existente

- `docs/BACKUP_AND_RECOVERY.md` existe e descreve arquitectura, manifesto, GFS, workflows e runbook.
- `docs/backup/` não existia; este documento é o primeiro ficheiro do diretório.
- Divergências documentais detectadas em `docs/BACKUP_AND_RECOVERY.md`:
  - A linha 105 diz que `AGE_PRIVATE_KEY` é "apenas consumida pelo restore drill", mas `backup-operational-preflight.yml:33` também a consome (e valida round-trip nas linhas 127-135).
  - A lista de configuração GitHub (linhas 94-113) não menciona `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`, usado em `backup-operational-preflight.yml:31,72,100`.

### Referências exatas por ficheiro

- `.github/workflows/database-backup.yml`: 17 (`vars.BACKUP_ENABLED`), 39 (`DATABASE_URL_UNPOOLED`), 40 (`AGE_PUBLIC_KEY`), 41 (`R2_ACCOUNT_ID`), 42 (`R2_BUCKET`), 43 (`R2_ACCESS_KEY_ID`), 44 (`R2_SECRET_ACCESS_KEY`), 45 (`HC_PING_URL`), 46 (`GITHUB_RUN_ID`), 47 (`backup-database.sh`).
- `.github/workflows/backup-operational-preflight.yml`: 25-37 (env block completo), 63 (`unset`), 72/75 (verificação de presença), 80-86 (flags), 100-123 (allowlist PostgreSQL e verificação read-only), 127-139 (`age` round-trip), 143-155 (R2 read-only), 161-165 (formato de URL de monitorização), 189-196 (resultado `PASS`/`BLOCKED`), 198-204 (artefacto).
- `.github/workflows/backup-schema-gates.yml`: 50 (sintaxe), 52/54/57 (testes), 59-100 (PostgreSQL 16 local e snapshot), 104 (`NEON_TEST_DATABASE_URL_UNPOOLED`), 107-111 (ausência do secret Neon não falha; regista `BLOCKED` e termina 0).
- `.github/workflows/restore-drill.yml`: 17 (`vars.RESTORE_DRILL_ENABLED`), 51 (`R2_ACCOUNT_ID`), 52 (`R2_BUCKET`), 53 (`R2_ACCESS_KEY_ID`), 54 (`R2_SECRET_ACCESS_KEY`), 55 (`AGE_PRIVATE_KEY`), 56 (`HC_DRILL_PING_URL`), 57 (`GITHUB_RUN_ID`), 58 (`RESTORE_DATABASE_URL`), 59 (`restore-drill.sh`), 72-75 (R2 para publicar relatório), 80 (upload do relatório).
- `scripts/backup/backup-database.sh`: 10 (lista required), 11 (falha se faltar), 14 (AWS derivado), 15-16 (região/endpoint derivados), 31/33/40/44/55/59 (`DATABASE_URL_UNPOOLED`), 46/57 (`AGE_PUBLIC_KEY`), 98/102/113/115/123/124 (`R2_BUCKET`), 132-137 (`GFS_PRUNE_ENABLED`), 140 (`HC_PING_URL`).
- `scripts/backup/restore-drill.sh`: 28/30 (`HC_DRILL_PING_URL`, guardado), 49 (lista required), 50 (falha se faltar), 52-53 (AWS/endpoint derivados), 58 (`AGE_PRIVATE_KEY`), 63/68/93 (`R2_BUCKET`), 110/115/117/130 (`RESTORE_DATABASE_URL`), 28/30 pings de sucesso/falha.

## Variáveis por contexto

Legenda de estado: `GAP` = ausente onde é necessária; `AUSENTE (default seguro)` = não definida e o comportamento por omissão é o seguro; `NÃO VERIFICADO` = serviço externo sem acesso nesta auditoria. Nenhum valor foi consultado.

### GitHub Actions Secrets (workflow-level)

| Variável | Usada em | Formato | Obrigatória | Estado |
|---|---|---|---|---|
| `DATABASE_URL_UNPOOLED` | `database-backup.yml:39`; `backup-operational-preflight.yml:32`; `backup-database.sh:10,31,33,40,44,55,59` | URI PostgreSQL unpooled/direct da base de dados de produção (não pooler) | Sim (backup e preflight DB) | `GAP` — ausente do repositório e dos 8 environments |
| `AGE_PRIVATE_KEY` | `backup-operational-preflight.yml:33,127-135`; `restore-drill.yml:55`; `restore-drill.sh:49,58` | Chave privada/identity `age`; nunca entregue ao workflow de backup | Sim (preflight e restore drill); não usada pelo backup | `GAP` — ausente |
| `R2_ACCESS_KEY_ID` | `database-backup.yml:43`; `backup-operational-preflight.yml:34`; `restore-drill.yml:53,74`; `backup-database.sh:10,14`; `restore-drill.sh:49,52` | Access Key ID de API token Cloudflare R2 dedicado ao bucket | Sim (backup, preflight, restore) | `GAP` — ausente |
| `R2_SECRET_ACCESS_KEY` | `database-backup.yml:44`; `backup-operational-preflight.yml:35`; `restore-drill.yml:54,75`; `backup-database.sh:10,14`; `restore-drill.sh:49,52` | Secret Access Key do mesmo API token Cloudflare R2 | Sim (backup, preflight, restore) | `GAP` — ausente |
| `HC_PING_URL` | `database-backup.yml:45`; `backup-operational-preflight.yml:36`; `backup-database.sh:10,140` | URL HTTPS de ping de sucesso healthchecks.io (janela recomendada 26h) | Sim (backup e preflight) | `GAP` — ausente |
| `HC_DRILL_PING_URL` | `backup-operational-preflight.yml:37`; `restore-drill.yml:56`; `restore-drill.sh:28,30,49` | URL HTTPS de ping do restore drill (janela recomendada 33 dias) | Sim (restore drill e preflight) | `GAP` — ausente |
| `NEON_TEST_DATABASE_URL_UNPOOLED` | `backup-schema-gates.yml:104` | URI PostgreSQL unpooled de base de dados Neon **de teste**, separada de produção | Não (opcional; sem ela o gate regista `BLOCKED` e termina 0) | `GAP` — ausente; não bloqueia backup/restore, apenas o gate de snapshot Neon |

Notas de dependência:
- `AGE_PRIVATE_KEY` é usado apenas por preflight e restore drill; o workflow `database-backup.yml` não o recebe (linhas 38-46 não o incluem).
- `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY` são convertidos internamente em `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` (`backup-database.sh:14`, `restore-drill.sh:52`); esses nomes AWS são derivados e não devem ser configurados manualmente para o backup.
- `HC_PING_URL` e `HC_DRILL_PING_URL` são obrigatórios nas listas `required` dos scripts; no preflight são apenas validados por formato (sem pedidos HTTP).
- `GITHUB_RUN_ID` é fornecido automaticamente pelo GitHub (`database-backup.yml:46`, `restore-drill.yml:57`); não é configurável nem secreto.

### GitHub Actions Variables

| Variável | Usada em | Formato | Default | Estado |
|---|---|---|---|---|
| `AGE_PUBLIC_KEY` | `database-backup.yml:40`; `backup-operational-preflight.yml:25`; `backup-database.sh:10,46,57` | Chave pública `age` (validada por formato no preflight) | Sem default; ausente faz o script falhar em `required` | `GAP` — ausente (0 repository variables; 0 variables nos environments) |
| `R2_ACCOUNT_ID` | `database-backup.yml:41`; `backup-operational-preflight.yml:26`; `restore-drill.yml:51,72`; `backup-database.sh:10,16`; `restore-drill.sh:49,53` | ID da conta Cloudflare que constrói `https://<account-id>.r2.cloudflarestorage.com` | Sem default | `GAP` — ausente |
| `R2_BUCKET` | `database-backup.yml:42`; `backup-operational-preflight.yml:27`; `restore-drill.yml:52,73`; `backup-database.sh:10,98,102,113,115,123,124`; `restore-drill.sh:49,63,68,93` | Nome do bucket R2 privado (recomendado: `aldeias-games-backups`) | Sem default | `GAP` — ausente |
| `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS` | `backup-operational-preflight.yml:31,72,100-101` | Lista separada por vírgulas de hostnames PostgreSQL exatos explicitamente aprovados como alvos de teste **não-produção** | Vazio/ausente → verificação DB fica `BLOCKED` (linhas 100-123) | `GAP` — ausente; não documentada em `docs/BACKUP_AND_RECOVERY.md` |
| `BACKUP_ENABLED` | `database-backup.yml:17`; `backup-operational-preflight.yml:28,72,80-86,175,178` | `'true'` ou `'false'` (preflight valida estes valores) | Ausente equivale a falso para o agendamento; `workflow_dispatch` contorna a guarda | `AUSENTE (default seguro)` — não definida; **NÃO ativar** |
| `RESTORE_DRILL_ENABLED` | `restore-drill.yml:17`; `backup-operational-preflight.yml:29,72,80-86,175,178` | `'true'` ou `'false'` (preflight valida estes valores) | Ausente equivale a falso para o agendamento; `workflow_dispatch` contorna a guarda | `AUSENTE (default seguro)` — não definida; **NÃO ativar** |

### Cloudflare R2 (configurar no dashboard)

| Variável | Formato | Obrigatória | Estado |
|---|---|---|---|
| `R2_ACCOUNT_ID` (mapeada para GitHub Variable) | ID da conta Cloudflare | Sim | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub (variable ausente) |
| `R2_BUCKET` (mapeada para GitHub Variable) | Nome do bucket privado | Sim | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub |
| `R2_ACCESS_KEY_ID` (mapeada para GitHub Secret) | Access Key ID do API token R2 | Sim | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub |
| `R2_SECRET_ACCESS_KEY` (mapeada para GitHub Secret) | Secret Access Key do API token R2 | Sim | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub |

Notas R2:
- O backup não usa `R2_ENDPOINT` nem `R2_ACCESS_KEY`/`R2_SECRET_KEY`; constrói o endpoint a partir de `R2_ACCOUNT_ID` (`backup-database.sh:16`, `restore-drill.sh:53`).
- O token deve ser dedicado ao bucket (Object Read, Write e List limitados ao bucket), não reutilizando credenciais globais da conta. O restore drill também escreve o relatório em `backups/drills/<run-id>/restore-drill-report.json` (`restore-drill.yml:80`), pelo que precisa de escrita nesse bucket.
- O bucket e as credenciais não são inspecionáveis a partir do repositório; o estado do dashboard não foi verificado nesta auditoria.

### Neon (configurar no dashboard)

| Variável | Formato | Obrigatória | Estado |
|---|---|---|---|
| `DATABASE_URL_UNPOOLED` (mapeada para GitHub Secret) | URI PostgreSQL unpooled/direct da base de dados de produção | Sim (backup e preflight DB) | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub |
| `NEON_TEST_DATABASE_URL_UNPOOLED` (mapeada para GitHub Secret) | URI PostgreSQL unpooled de base de dados Neon de teste, separada de produção | Não (opcional; apenas gate de snapshot) | `NÃO VERIFICADO` no dashboard; `GAP` no GitHub |

Notas Neon:
- Nunca colocar a ligação de produção no secret de teste `NEON_TEST_DATABASE_URL_UNPOOLED`.
- O dump e o preflight usam o endpoint unpooled; `DATABASE_URL` existente em `.env`/`.env.local`/Vercel é a variável da aplicação e não substitui `DATABASE_URL_UNPOOLED` do backup.

### Local (`.env` / `.env.local`)

| Variável | Obrigatória para backup local | Estado |
|---|---|---|
| `AGE_PUBLIC_KEY` | Não — backup corre em GitHub Actions | Ausente em `.env` e `.env.local` |
| `AGE_PRIVATE_KEY` | Não | Ausente em `.env` e `.env.local` |
| `R2_ACCOUNT_ID` | Não | Ausente em `.env` e `.env.local` |
| `R2_BUCKET` | Não | Ausente em `.env` e `.env.local` |
| `R2_ACCESS_KEY_ID` | Não | Ausente em `.env` e `.env.local` |
| `R2_SECRET_ACCESS_KEY` | Não | Ausente em `.env` e `.env.local` |
| `DATABASE_URL_UNPOOLED` | Não | Ausente em `.env` e `.env.local` |
| `HC_PING_URL` | Não | Ausente em `.env` e `.env.local` |
| `HC_DRILL_PING_URL` | Não | Ausente em `.env` e `.env.local` |
| `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS` | Não | Ausente em `.env` e `.env.local` |
| `NEON_TEST_DATABASE_URL_UNPOOLED` | Não | Ausente em `.env` e `.env.local` |
| `GFS_PRUNE_ENABLED` | Não — opcional do script; não usar | Ausente em `.env` e `.env.local` |

Confirmado por nomes de chave (sem leitura de valores): `.env` e `.env.local` existem; `local.env` não existe; `.env` contém a chave da aplicação `DATABASE_URL`, mas não `DATABASE_URL_UNPOOLED`. Variáveis de aplicação relacionadas com os achados da Tarefa 2: `NEXTAUTH_SECRET` presente apenas em `.env`; `TOTP_ENCRYPTION_KEY` presente em `.env` e `.env.local`; `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` ausentes de ambos.

## Divergências identificadas

### R2 naming

Código da aplicação (`src/lib/storage.ts`):
- Linhas 9-13: lê `S3_BUCKET` com fallback para `R2_BUCKET`, `S3_ENDPOINT` para `R2_ENDPOINT`, `S3_ACCESS_KEY` para **`R2_ACCESS_KEY`**, `S3_SECRET_KEY` para **`R2_SECRET_KEY`**, `S3_PUBLIC_URL` para `R2_PUBLIC_URL`.
- Linha 15: `useObjectStorage` exige bucket, endpoint, access key e secret key; linha 18: `useVercelBlob` usa `BLOB_READ_WRITE_TOKEN`.
- Linhas 89-103: `uploadToS3` lança erro "S3/R2 upload não implementado"; o fluxo activo de armazenamento é Vercel Blob (`BLOB_READ_WRITE_TOKEN`, presente na Vercel) com fallback local. Não há outro uso de `R2_ACCESS_KEY`/`R2_SECRET_KEY` em `src/`, `scripts/` ou `prisma/`.

Backup (`scripts/backup/` e `.github/workflows/`):
- `database-backup.yml:43-44`, `backup-operational-preflight.yml:34-35`, `restore-drill.yml:53-54,74-75`: usam `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY`.
- `backup-database.sh:10,14` e `restore-drill.sh:49,52`: exigem `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY` e exportam-nos como `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`.
- O backup obtém o endpoint de `R2_ACCOUNT_ID` (`backup-database.sh:16`, `restore-drill.sh:53`), não de `R2_ENDPOINT`.
- Não existe fallback entre os dois pares de nomes em nenhum dos lados.

Impacto e nuance:
- O pipeline de backup é internamente consistente: workflows, scripts e `docs/BACKUP_AND_RECOVERY.md` usam todos `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`. O backup não quebra pelo naming em si; quebra se esses dois secrets (e as variables `R2_ACCOUNT_ID`/`R2_BUCKET`) não existirem — actualmente todos estão ausentes.
- A divergência é entre a aplicação (`src/lib/storage.ts`) e o pipeline de backup. Se as mesmas credenciais R2 forem partilhadas entre ambos ou se alguém configurar apenas o par `R2_ACCESS_KEY`/`R2_SECRET_KEY`, o backup falha nas pré-condições (`missing required environment variable: R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY`) e a app não ativa object storage.
- `R2_BUCKET` é o único nome comum aos dois lados; `R2_ACCOUNT_ID`/`R2_ENDPOINT` e `R2_ACCESS_KEY_ID`/`R2_ACCESS_KEY` não coincidem.

Recomendação (decisão do responsável; não alterado nesta tarefa): adoptar **`R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`** como convenção canónica, por ser a nomenclatura nativa Cloudflare/AWS e já usada de ponta a ponta pelos três workflows, dois scripts e documentação de backup. Alinhar depois `src/lib/storage.ts` numa tarefa própria (renomear ou aceitar alias legado temporário), sem alterar o pipeline de backup testado. A alternativa de mudar workflows/scripts para `R2_ACCESS_KEY`/`R2_SECRET_KEY` exige tocar no pipeline e nos testes; a aceitação de ambos com fallback adiciona dívida técnica.

### TOTP_ENCRYPTION_KEY

- Definida em: `.env`, `.env.local`, GitHub repository secrets (`TOTP_ENCRYPTION_KEY`), Vercel (production `sensitive`; development/preview `encrypted`) e workflows `.github/workflows/audit-vercel-totp.yml:93-94,97-98` e `.github/workflows/configure-vercel-totp.yml:22,34-35` (apenas para configurar/auditar presença na Vercel).
- Referências no código `src/`, `scripts/`, `prisma/`: **nenhuma** (`grep TOTP_ENCRYPTION_KEY` sem resultados).
- Acesso dinâmico `process.env[...]`: único caso encontrado é `src/app/api/health/route.ts:19-20`, que verifica `JWT_SECRET` e `DATABASE_URL`, não `TOTP_ENCRYPTION_KEY`.
- O código MFA (`src/lib/mfa.ts`, `mfa-challenge.ts` e rotas `auth/mfa/*`) usa TOTP via `otplib` e armazena/usa o segredo em `TwoFactorAuth.secret` sem ler `TOTP_ENCRYPTION_KEY`.
- Conclusão: variável **órfã no runtime da aplicação**; a única utilização é em workflows administrativos da Vercel para presença/configuração. Impacto: rodar/alterar a chave não tem efeito no 2FA; se a intenção era cifragem em repouso dos segredos TOTP, essa protecção não está implementada. É dívida técnica/decisão pendente (remover configuração órfã ou implementar uso), sem impacto no backup.

### NEXTAUTH_SECRET

- Existe em `.env`; ausente em `.env.local`, GitHub secrets e Vercel (confirmado por nomes na Vercel; 13 chaves, sem `NEXTAUTH_SECRET`).
- Única referência no código: `src/lib/auth-options.ts:97` — `secret: process.env.NEXTAUTH_SECRET` (sem fallback literal; `undefined` se ausente). `authOptions` é exportado na linha 30 e o ficheiro termina com `export default NextAuth(authOptions)` na linha 100.
- `authOptions` é importado por `src/app/api/auth/mfa/setup/route.ts:3` e `src/app/api/auth/mfa/verify/route.ts:3`, mas não é invocado nessas rotas (usam `getUserFromRequest` de `@/lib/auth`). Não existe rota `[...nextauth]` em `src/app`.
- O login principal (`src/app/api/auth/login/route.ts`) usa o JWT próprio da aplicação (`generateToken` nas linhas 144 e 319; `src/lib/auth.ts:31` lê `JWT_SECRET`, com validação de comprimento/entropia nas linhas 34-48). `JWT_SECRET` está presente na Vercel em production (`sensitive`) e development/preview (`encrypted`).
- Conclusão: o login principal **não depende** de `NEXTAUTH_SECRET`; não existe fallback inseguro no código (não há `process.env.NEXTAUTH_SECRET || "..."`). A ausência na Vercel é um risco latente apenas para o caminho NextAuth legado (`auth-options.ts`), que actualmente não serve o login nem tem handler montado. Decisão recomendada: remover imports/legado não usados ou, se o caminho NextAuth for reactivado, adicionar `NEXTAUTH_SECRET` à Vercel antes de o usar.

### VAPID fallback inseguro

- Localização: `src/app/api/push/vapid-keys/route.ts:16-17` contém valores literais de fallback para `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` (valores deliberadamente não reproduzidos neste documento). A função `getVapidKeys` está nas linhas 6-22; se qualquer das variáveis faltar, devolve os literais em vez de falhar.
- Não existe verificação de `NODE_ENV`; o fallback aplica-se em qualquer ambiente, incluindo produção.
- `GET /api/push/vapid-keys` (linhas 24-31) devolve a chave pública ao cliente. A chave privada de fallback não é devolvida pela rota, mas está literalmente no código-fonte.
- `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` estão ausentes de `.env`, `.env.local`, GitHub vars/secrets e Vercel. `src/hooks/useNotifications.tsx:100` lê `NEXT_PUBLIC_VAPID_PUBLIC_KEY` de `window.ENV` (também não configurada) e não usa esta rota directamente.
- Conclusão: o fallback está activo em produção sempre que a rota é chamada enquanto as variáveis não existirem; é um risco de configuração/segurança (chaves de teste estáticas em código). Recomendação: remover o fallback e falhar de forma explícita (ex.: erro 503) quando as chaves faltarem, e configurar chaves VAPID reais se a funcionalidade de push for pretendida. Não alterado nesta tarefa.

### Mapeamento dos 15 itens reportados na Tarefa 2

| Nome | Contexto | Onde configurar | Obrigatória para backup/restore | Estado actual |
|---|---|---|---|---|
| `AGE_PRIVATE_KEY` | GitHub Actions Secret | GitHub Secrets (valor gerado localmente; cópia em cofre) | Sim para preflight e restore drill; não para backup | `GAP` |
| `DATABASE_URL_UNPOOLED` | GitHub Actions Secret | GitHub Secrets (valor do dashboard Neon) | Sim para backup e preflight DB | `GAP` |
| `HC_DRILL_PING_URL` | GitHub Actions Secret | GitHub Secrets (valor do healthchecks.io) | Sim para restore drill e preflight | `GAP` |
| `HC_PING_URL` | GitHub Actions Secret | GitHub Secrets (valor do healthchecks.io) | Sim para backup e preflight | `GAP` |
| `NEON_TEST_DATABASE_URL_UNPOOLED` | GitHub Actions Secret | GitHub Secrets (valor do dashboard Neon, BD de teste) | Não (gate opcional de snapshot Neon) | `GAP` |
| `R2_ACCESS_KEY_ID` | GitHub Actions Secret | GitHub Secrets (valor do dashboard Cloudflare R2) | Sim | `GAP` |
| `R2_SECRET_ACCESS_KEY` | GitHub Actions Secret | GitHub Secrets (valor do dashboard Cloudflare R2) | Sim | `GAP` |
| `VERCEL_ORG_ID` | GitHub Actions Secret | GitHub Secrets | Não — fora do backup; usado em `audit-vercel-totp.yml:17` | `GAP` |
| `VERCEL_PROJECT_ID` | GitHub Actions Secret | GitHub Secrets | Não — fora do backup; usado em `audit-vercel-totp.yml:16` | `GAP` |
| `AGE_PUBLIC_KEY` | GitHub Actions Variable | GitHub Variables (valor derivado do par age) | Sim para backup e preflight | `GAP` |
| `BACKUP_ENABLED` | GitHub Actions Variable | GitHub Variables (flag `true`/`false`) | Não (default desligado) | `AUSENTE (default seguro)` — não ativar |
| `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS` | GitHub Actions Variable | GitHub Variables (hostnames exatos não-produção) | Sim para o gate DB do preflight; não para backup/restore | `GAP` |
| `R2_ACCOUNT_ID` | GitHub Actions Variable | GitHub Variables (valor do dashboard Cloudflare) | Sim | `GAP` |
| `R2_BUCKET` | GitHub Actions Variable | GitHub Variables (nome do bucket) | Sim | `GAP` |
| `RESTORE_DRILL_ENABLED` | GitHub Actions Variable | GitHub Variables (flag `true`/`false`) | Não (default desligado) | `AUSENTE (default seguro)` — não ativar |

`VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` não pertencem ao circuito de backup; servem o workflow `audit-vercel-totp.yml` (e existem IDs hardcoded noutro workflow de reconciliação). Podem ser configurados separadamente quando esse workflow for usado; não bloqueiam backup/restore.

## Ativação controlada

### BACKUP_ENABLED

- Estado actual: **não definido** em GitHub repository variables, environments (0 variables), `.env` ou `.env.local`.
- Default: ausente → a condição `vars.BACKUP_ENABLED == 'true'` é falsa; o job agendado de `database-backup.yml` não corre. A condição tem `|| github.event_name == 'workflow_dispatch'` (`database-backup.yml:17`), pelo que um dispatch manual contorna a flag, mas falhará nas pré-condições do script enquanto os secrets/variables obrigatórios faltarem.
- Para ativar (decisão futura, após configuração e validação): definir a repository variable `BACKUP_ENABLED` com o valor `'true'`. **NÃO ativar sem validação prévia.** O preflight apenas reporta o estado `PRESENT`/`MISSING`/`INVALID` e nunca modifica flags (`backup-operational-preflight.yml:79-86,190`).

### RESTORE_DRILL_ENABLED

- Estado actual: **não definido** em GitHub repository variables, environments (0 variables), `.env` ou `.env.local`.
- Default: ausente → a condição `vars.RESTORE_DRILL_ENABLED == 'true'` é falsa; o job agendado de `restore-drill.yml` não corre. `workflow_dispatch` contorna a guarda (`restore-drill.yml:17`), mas o script falhará se os secrets/required vars faltarem.
- Para ativar (decisão futura, após configuração e validação): definir a repository variable `RESTORE_DRILL_ENABLED` com o valor `'true'`. **NÃO ativar sem validação prévia.**

### GFS_PRUNE_ENABLED (opcional, bloqueado)

- Estado actual: não definido em `.env`, `.env.local`, workflows ou GitHub vars/secrets; não é necessário configurar.
- Default: ausente → pruning desativado (`backup-database.sh:132-137`). Mesmo com `'true'`, o script registra `BLOCKED` e não apaga objetos; `r2-integrity.mjs` devolve sempre `deletionAuthorized: false`. **Não ativar.**

## Instruções de configuração

Seguir esta ordem; não ativar flags nem executar workflows de backup/restore nesta fase.

1. **Cloudflare R2**
   - Onde: dashboard Cloudflare → R2.
   - O que fazer: criar bucket privado (nome recomendado `aldeias-games-backups`); anotar o `R2_ACCOUNT_ID`; criar API token dedicado com permissões Object Read, Write e List limitadas ao bucket (o backup precisa de escrita/leitura/listagem; o restore drill precisa de leitura e de escrita para o relatório em `backups/drills/`); ativar MFA na conta e não reutilizar credenciais globais.
   - Como verificar: confirmar no dashboard o nome do bucket, o account ID e que o token está restrito ao bucket. Os valores devem ser guardados diretamente no cofre/GitHub, nunca em documentação, chat ou commits.

2. **Par de chaves age**
   - Onde: máquina local segura.
   - O que fazer: gerar um par de chaves `age` (por exemplo com `age-keygen`, guardando a chave privada fora do repositório e em cofre físico/gestor de palavras-passe). A chave pública vai para a GitHub Variable `AGE_PUBLIC_KEY`; a chave privada vai para o GitHub Secret `AGE_PRIVATE_KEY` (apenas preflight/restore drill; nunca para o workflow de backup).
   - Como verificar: o preflight valida o formato e faz round-trip de cifragem/decifragem (`backup-operational-preflight.yml:127-139`); não executar o preflight até todos os passos estarem configurados e haver autorização.

3. **healthchecks.io**
   - Onde: dashboard healthchecks.io.
   - O que fazer: criar dois checks: backup com janela de 26 horas e restore drill com janela de 33 dias; copiar os respectivos ping URLs HTTPS para os GitHub Secrets `HC_PING_URL` e `HC_DRILL_PING_URL`.
   - Como verificar: o preflight apenas valida o formato HTTPS (sem enviar pedidos); o backup faz ping no sucesso (`backup-database.sh:140`) e o restore drill faz ping de sucesso/falha (`restore-drill.sh:27-31`). Não disparar pings manuais nesta fase.

4. **Neon**
   - Onde: dashboard Neon / consola do projeto.
   - O que fazer: obter a connection string unpooled/direct da base de dados de produção e guardá-la no GitHub Secret `DATABASE_URL_UNPOOLED`; criar/identificar uma base de dados Neon separada de teste e, se se quiser desbloquear o gate de snapshot, guardar a respectiva URI unpooled no GitHub Secret opcional `NEON_TEST_DATABASE_URL_UNPOOLED`.
   - Como verificar: confirmar que a URI de produção é unpooled, que o utilizador tem acesso de leitura às oito tabelas críticas usadas por `pg_dump`/`COPY`, e que a URI de teste aponta para outra base de dados (nunca produção).

5. **GitHub Actions Variables**
   - Onde: GitHub → repositório → Settings → Secrets and variables → Actions → Variables → New repository variable.
   - O que fazer: criar, com os nomes exatos: `AGE_PUBLIC_KEY`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS` (apenas hostnames exatos de alvos de teste não-produção, separados por vírgula, se o gate DB do preflight for usado), `BACKUP_ENABLED` e `RESTORE_DRILL_ENABLED`. Manter as duas flags a `false` durante a preparação (ou deixá-las ausentes); **não as definir como `true`**.
   - Como verificar: confirmar os nomes em Settings ou com `gh variable list` (nomes apenas; não partilhar valores).

6. **GitHub Actions Secrets**
   - Onde: GitHub → repositório → Settings → Secrets and variables → Actions → Secrets → New repository secret.
   - O que fazer: criar `DATABASE_URL_UNPOOLED`, `AGE_PRIVATE_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `HC_PING_URL`, `HC_DRILL_PING_URL` e, opcionalmente, `NEON_TEST_DATABASE_URL_UNPOOLED`; colar cada valor a partir do respectivo serviço/cofre. Os secrets `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` só são necessários para o workflow de auditoria Vercel TOTP, fora do backup.
   - Como verificar: confirmar os nomes com `gh secret list` (nomes apenas); nunca imprimir valores.

7. **Verificação futura (não executar nesta tarefa)**
   - Só depois de todos os passos anteriores e com autorização: executar manualmente `Backup operational preflight` e exigir relatório JSON `result: PASS` (sem escrever na BD, sem upload R2 e sem alterar flags); depois executar manualmente `Database backup (encrypted R2)` e confirmar staging, verificação SHA-256, publicação daily e manifesto (evidência de nível 2); depois executar manualmente `PostgreSQL 16 restore drill` e exigir relatório com `result: PASS`, oito tabelas validadas e `referential_integrity_ok: true` (evidência de nível 3). Só então o responsável decide se ativa as flags e schedules.

Ordem de ativação recomendada no futuro: credenciais R2 → par de chaves age → variáveis/secrets GitHub → preflight manual → backup manual → restore drill manual → decisão de ativação das flags.

## O que falta (depende do utilizador)

- **Cloudflare R2:** criar bucket privado, obter `R2_ACCOUNT_ID` e criar API token dedicado; fornecer `R2_ACCOUNT_ID` e `R2_BUCKET` como GitHub Variables e `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY` como GitHub Secrets.
- **age:** gerar par de chaves; fornecer `AGE_PUBLIC_KEY` como GitHub Variable e `AGE_PRIVATE_KEY` como GitHub Secret (com cópia offline segura).
- **healthchecks.io:** criar dois checks e fornecer `HC_PING_URL` e `HC_DRILL_PING_URL` como GitHub Secrets.
- **Neon:** fornecer a URI unpooled de produção em `DATABASE_URL_UNPOOLED`; opcionalmente, fornecer a URI unpooled da base de dados de teste em `NEON_TEST_DATABASE_URL_UNPOOLED`.
- **GitHub Actions:** criar as 6 repository variables em falta (`AGE_PUBLIC_KEY`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `BACKUP_PREFLIGHT_ALLOWED_DB_HOSTS`, `BACKUP_ENABLED`, `RESTORE_DRILL_ENABLED`) e os 6 repository secrets de backup em falta (`DATABASE_URL_UNPOOLED`, `AGE_PRIVATE_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `HC_PING_URL`, `HC_DRILL_PING_URL`) mais o secret opcional `NEON_TEST_DATABASE_URL_UNPOOLED`; manter `BACKUP_ENABLED`/`RESTORE_DRILL_ENABLED` desligadas até validação.
- **Fora do backup (dívida da Tarefa 2 a decidir):**
  - R2 naming: escolher convenção canónica (recomendação: `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`; alinhar `src/lib/storage.ts` depois).
  - `TOTP_ENCRYPTION_KEY`: remover se órfã ou implementar cifragem que a use.
  - `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`: remover fallback literal de `src/app/api/push/vapid-keys/route.ts:16-17` (falhar fechado) e configurar chaves reais se push for pretendido.
  - `NEXTAUTH_SECRET`/`auth-options.ts`: decidir remover o caminho NextAuth legado não usado ou adicionar o secret à Vercel antes de o reactivar.
  - Vercel: restantes variáveis funcionais (Stripe, MB Way, SMTP/SMS, Sentry, Apple) continuam por configurar conforme a auditoria da Tarefa 2; `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` apenas se o workflow `audit-vercel-totp.yml` for usado.
- **Decisões pendentes do responsável:** convenção R2 canónica; destino de `TOTP_ENCRYPTION_KEY`; remoção do fallback VAPID; destino de `NEXTAUTH_SECRET`/`auth-options.ts`; ordem e autorização para configurar/validar backup e só depois ativar `BACKUP_ENABLED`/`RESTORE_DRILL_ENABLED`.
- **Não realizado nesta auditoria (por regra):** nenhum valor de variável/segredo foi lido ou impresso; nenhum workflow de backup/preflight/restore/pruning foi executado; nenhuma flag foi ativada; nenhum código ou workflow foi alterado.
