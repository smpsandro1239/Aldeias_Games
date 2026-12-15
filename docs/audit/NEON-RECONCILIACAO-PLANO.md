# Plano de reconciliação Neon — P0 produção (15/12/2026)

**Estado: AGUARDA AUTORIZAÇÃO DO SANDRO — NÃO EXECUTAR sem autorização expressa.**
Nenhuma escrita foi feita na Neon nesta missão (apenas SELECTs de diagnóstico e
`prisma migrate status`). Deployment de produção confirmado: projeto Vercel
`aldeiasgame`, deployment `dpl_9KwWgtA8bSc1nJsq4in2gtvgTsr9`, READY, SHA
`672c1ebbb364253105cac8ca54b94e371d88383d` (main), alias `aldeiasgame.vercel.app`.

## Causa provada dos HTTP 500 (logs de runtime de produção)

| Endpoint | Excepção real (runtime) | Objecto | Migration que cria o objecto |
|---|---|---|---|
| `GET /api/aldeias` | P2022 `aldeias.nif` does not exist (`prisma.aldeia.findMany`) | Aldeia.nif (+ tipoPagamento, stripeAccountId) | `20261212120000_add_hybrid_payment` |
| `GET /api/jogos?ativos=true` | P2022 `jogos.precoCents` does not exist (`prisma.jogo.findMany`) | Jogo.precoCents (e restantes *Cents) | `00000003_migrate_float_to_cents` |
| `GET /api/eventos?publico=true` | P2022 `jogos.precoCents` (`prisma.evento.findMany` c/ include jogos) | Jogo.precoCents | `00000003_migrate_float_to_cents` |
| `POST /api/auth/login` | `users.saldoCents` does not exist (`prisma.user.findUnique`) | User.saldoCents (+ comissaoTotalCents) | `00000003_migrate_float_to_cents` |

Causa: divergência de schema Neon vs código. `SELECT 1` e env vars essenciais
(`DATABASE_URL`, `JWT_SECRET` presentes no ambiente production) estão OK.

## Matriz de divergência

`prisma migrate status` na Neon: **"last common migration is: null"** — históricos
disjuntos. A Neon tem 24 migrations antigas aplicadas (20260528…20261203,
terminadas OK, nenhuma rollback); a cadeia local tem 11.

| Migration | Local | Neon | Risco/observação |
|---|---|---|---|
| 24 antigas `20260528222901_add_tombola_fields` … `20261203001000_add_wallet_topup_idempotency` | — (não existem no repo) | Aplicadas (finished=true) | O schema físico resultante é o estado actual da Neon (abaixo) |
| `00000000_baseline` | Presente | Não aplicada | **CREATE TABLE sobre tabelas existentes → `migrate deploy` directo falha aqui** |
| `00000001_add_saldo_inicial` | Presente | Não aplicada (valor enum em falta) | ALTER TYPE ADD VALUE |
| `00000002_unique_saldo_inicial` | Presente | Não aplicada (índice em falta) | Unique parcial; duplicados impossíveis antes do enum existir (0 possíveis) |
| `00000003_migrate_float_to_cents` | Presente | Não aplicada | 22 renames Float→Cents com dados (ver plano) |
| `00000004_add_ledger_compensations` | Presente | Não aplicada (tipo/enum/colunas em falta) | Aditiva |
| `00000004_add_vault_payout_proof_reference` | Presente | Não aplicada | ADD COLUMN |
| `20261212120000_add_hybrid_payment` | Presente | Não aplicada | ADD COLUMN aldeias (nif é o P2022 de `/api/aldeias`) |
| `20261213000000_add_sponsorship` | Presente | Não aplicada (tabelas/enums em falta) | CREATE TABLE vazias |
| `20261214000000_add_fee_referencia` | Presente | Não aplicada | ADD COLUMN (na tabela nova) |
| `20261214010000_f7_sponsorship_*` | Presente | Não aplicada | ADD COLUMN + CREATE TABLE cleanup |
| `20261215060000_reconcile_neon_legacy_schema` (nova) | Presente | Não aplicada | **Delta guarded Neon→schema (este plano)** |

Delta exacto Neon→`schema.prisma` (gerado por `migrate diff --from-url`,
introspecção read-only, 193 linhas): 5 enums novos, `saldo_inicial` no enum,
os 22 renames *Cents, colunas aldeias/transacoes/vault em falta, 3 tabelas novas,
7 índices + unique `numeros_vendidos(jogoId,numero)`, 4 FKs — e apenas 2 DROPs
propostos pelo diff que este plano **recusa intencionalmente** (objectos extra
inofensivos: coluna `aldeias.isPublic` e índice `sorteios_jogoId_idx` ficam).

Dados actuais na Neon (contagens do diagnóstico): users 7, aldeias 3, eventos 2,
jogos 8, participações 18, transacções 8, numeros_vendidos 4 (0 grupos
duplicados — unique seguro), vaults 1, planos 1, prémios 9, vendas 0.

## A migration preparada

`prisma/migrations/20261215060000_reconcile_neon_legacy_schema/migration.sql` —
guarded e idempotente por desenho:

- From-zero (cadeia local): **no-op** (enums via `duplicate_object`, renames
  saltados quando a coluna antiga não existe, `ADD COLUMN IF NOT EXISTS`,
  `CREATE TABLE/INDEX IF NOT EXISTS`, FKs por nome, INSERT `ON CONFLICT`).
- Neon legada: aplica o delta **sem perda de dados** — renames com
  `ROUND(x*100)` (nunca DROP+ADD), backfill defensivo NULL→0 só nos pares
  NOT NULL, nada de DROP COLUMN/TABLE/INDEX.
- Validada: PG local descartável (PGlite WASM) — caminho Neon-like
  (baseline + Float: `12.34→1234`, `2.5→250` preservados; enums/tabelas/colunas
  criados; 2ª aplicação idempotente) e cadeia completa from-zero + reconcile.
  Validação PG16 autoritativa no CI (`migration-seed-validation` corre a cadeia
  toda + drift check em cada push; `post-refactor-proof` despachado neste SHA).

## Plano de execução (SÓ após autorização expressa)

Pré-condições: janela de baixo tráfego; nenhum deploy concorrente; reler
duplicados dos uniques imediatamente antes (numeros_vendidos e — após o enum —
referências `saldo_inicial`).

1. **Backup primeiro** (snapshot/branch Neon no console, ou dump verificável):
   ```bash
   pg_dump "$DIRECT_DATABASE_URL" -Fc -f backup-neon-pre-reconcile.dump
   pg_restore --list backup-neon-pre-reconcile.dump | head   # verificar legibilidade
   ```
   (`$DIRECT_DATABASE_URL` = endpoint directo Neon, não o pooler; obter no
   console — nunca imprimir nem commitar.)
2. **Aplicar a reconcile** statement-a-statement (autocommit; NUNCA embrulhar
   em BEGIN único — o `ALTER TYPE ... ADD VALUE` não corre em transacção):
   ```bash
   psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 \
     -f prisma/migrations/20261215060000_reconcile_neon_legacy_schema/migration.sql
   ```
   Locks: `ALTER TABLE` breves por tabela (ACCESS EXCLUSIVE); com os volumes
   actuais, segundos. A app começa a funcionar **já aqui** (o client já espera
   estas colunas; sem redeploy).
3. **Verificar resíduo esperado** — o diff deve conter apenas os 2 DROPs
   recusados (isPublic/índice extra):
   ```bash
   npx prisma@6.19.3 migrate diff --from-url "$DIRECT_DATABASE_URL" \
     --to-schema-datamodel prisma/schema.postgres.prisma --script
   ```
4. **Reconciliar o histórico** (só depois do passo 2 OK): apagar as 24 linhas
   antigas de `_prisma_migrations` e marcar as 11 locais como aplicadas:
   ```bash
   # SQL (1 statement, com o backup do passo 1 feito):
   DELETE FROM "_prisma_migrations";
   for m in <as 11 pastas de prisma/migrations por ordem>; do
     npx prisma@6.19.3 migrate resolve --applied "$m" --schema=prisma/schema.postgres.prisma
   done
   npx prisma@6.19.3 migrate status --schema=prisma/schema.postgres.prisma   # "up to date"
   ```
5. **Validar produção**: `GET /api/health` (200), `/api/aldeias`,
   `/api/jogos?ativos=true`, `/api/eventos?publico=true` (200, dados públicos),
   login/sessão/refresh com conta de teste autorizada pelo Sandro.

**Rollback:** restaurar o snapshot/branch ou `pg_restore` do backup do passo 1
(requer autorização própria; destrutivo para dados pós-backup). Não há script
de reversão dos renames preparado — o backup é a via.

**Riscos residuais:** arredondamento `ROUND` em meios-centavos (mesma política
da `00000003`); índice unique falha se surgirem duplicados entre a verificação
e a execução (re-verificar); mexer em `_prisma_migrations` exige o passo 2
concluído antes; endpoint pooler pode falhar DDL — usar o directo.

## Acções do Sandro associadas (fora desta migration)

- **Rodar a password da Neon / URL**: um comando de diagnóstico expôs a
  `DATABASE_URL` no transcript da sessão (ficheiro temporário já apagado, valor
  não repetido nos relatórios). Rodar no console Neon e actualizar a env
  `DATABASE_URL` na Vercel (Production) **antes** de a app perder acesso.
- **`CRON_SECRET` em falta no ambiente Production** do projecto `aldeiasgame`
  (confirmado por nomes de variáveis; valores nunca impressos): sem ele os
  crons (euromilhões recorrentes, RGPD, limpeza de rate-limits/tokens)
  devolvem 401. Criar a variável na Vercel. `STRIPE_*`/`MBWAY_*` também não
  estão no ambiente production (pagamentos aparentemente desactivados aí).
