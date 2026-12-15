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
- Neon legada: aplica o delta com renames `ROUND(x*100)` (nunca DROP+ADD),
  sem `DROP COLUMN/TABLE/INDEX`. Foi acrescentado um preflight global às 22
  conversões: bloqueia antes de qualquer DDL se um campo obrigatório contiver
  NULL, se existir NaN/Infinity ou se o resultado em cêntimos exceder Int32.
  Os sete campos anuláveis preservam NULL. **Não existe backfill NULL→0**:
  dados incompletos exigem reconciliação explícita, nunca substituição silenciosa.
- Validada em ambiente descartável (PGlite, motor PG em WASM — **não**
  substitui PG16 nativo): caminho Neon-like (`12.34→1234`, `2.5→250`;
  enums/tabelas/colunas criados; 2.ª aplicação idempotente) e cadeia completa
  from-zero + reconcile. Esta prova anterior não exercitava o novo preflight.
- **Prova PostgreSQL 16 (CI, autoritativa para o cenário from-zero):**
  - `post-refactor-proof` run 49483834858 (SHA `672c1ebb`, dispatch manual) —
    **SUCCESS** (job `proof`).
  - `migration-seed-validation` run 49483901248 (SHA `fd21e96c`, push) —
    **SUCCESS**: cadeia completa de migrations (incl. a reconcile como no-op)
    aplicada de fresco em PG16 + drift check a zero. Este run já inclui a
    reconcile no histórico, logo prova o cenário 1 em PG16.
- **Prova reforçada (PGlite, 15/12/2026):** dados representativos com
  negativos, zero, NULLs em campos anuláveis e execução parcial:
  contagens antes/depois iguais (users 3, jogos 1, participações 1,
  transacções 1, comissões 1); soma saldos `-37.91 → -3791` cents;
  `-50.25 → -5025`; NULLs anuláveis preservados
  (`custoQuadrado`, `bonusMeta`); meio-centavos observados
  (`10.005 → 1001`, `1.005 → 100` — política `ROUND` sobre double, herdada da
  `00000003`); retomada após parcial sem duplicação (`7.77 → 777`).
  Limitação declarada: cenários Neon-like validados no motor PGlite, não em
  PG16 nativo local (sem Docker nesta máquina); o cenário from-zero está
  provado em PG16 de CI.

## Prova PostgreSQL 16 do cenário legado — concluída

Workflow `.github/workflows/neon-legacy-reconcile-pg16.yml`:
- **Run 49488962343 — SUCCESS**, cenário legado em PostgreSQL 16 nativo descartável.
- Baseline legado aplicado; fixtures financeiras inseridas; migration executada;
  conversões positivas/negativas verificadas; NULL nullable preservado;
  segunda aplicação idempotente; NULL obrigatório bloqueado pelo preflight
  antes de qualquer DDL.
- A prova cobre os 22 pares no preflight, mas os valores de fixture são
  representativos e não constituem cópia nem amostra dos dados da Neon real.

## Prova PostgreSQL 16 do arquivo do histórico — concluída

Workflow `.github/workflows/neon-migration-history-archive-pg16.yml`:
- **Run 49489269559 — SUCCESS**, SHA `18aa979e1f792e3db5067c808ceef9e1fbbc123a`.
- Simulou 24 registos legados, copiou-os para
  `migration_archive."_prisma_migrations_legacy_archive"`, verificou contagem
  e pares nome/checksum, removeu os registos operacionais apenas na base
  descartável, marcou as 10 migrations locais restantes e confirmou
  `prisma migrate status` com 11 migrations locais e 24 arquivadas.
- Esta prova validou o mecanismo de arquivo em ambiente isolado; a versão
  inicial comparava contagem e nome/checksum, não todos os campos.

### Reforço em curso — comparação integral das linhas

No commit `99dbd09e90b9e52cf89ef49f60173d820126e103`, o workflow passou a
comparar origem e arquivo em ambas as direcções com `EXCEPT ALL`, abrangendo
todos os campos da linha (`id`, checksum, nome, timestamps, logs, estado e
`applied_steps_count`) antes de remover os registos simulados. A nova execução
PG16 **#49492230615 — SUCCESS** (SHA `99dbd09e90b9e52cf89ef49f60173d820126e103`). Todos os passos do job `archive-and-resolve` passaram, incluindo a comparação bidireccional integral com `EXCEPT ALL`, arquivo, marcação das migrations locais e validação final do `migrate status`.

A execução de arquivo é apenas uma prova de procedimento num PostgreSQL
descartável com 24 registos sintéticos. Não prova que as 24 linhas reais da
Neon foram lidas, copiadas ou preservadas, nem autoriza qualquer escrita em
produção.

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
   - **Verificado em 15/12/2026:** a `DATABASE_URL` actual de Production usa o
     endpoint **pooler** (host com `-pooler`). O DDL **não** deve correr pelo
     pooler: obter a connection string directa no console Neon. Se o host
     contiver `-pooler`, **PARAR** e obter o directo.
   - Sem `pg_restore --list` legível, **PARAR** (sem backup recuperável não se
     avança).

1b. **Estado inicial registado** (antes de qualquer escrita; guardar saída fora
   do repo):
   ```bash
   npx prisma@6.19.3 migrate status --schema=prisma/schema.postgres.prisma
   psql "$DIRECT_DATABASE_URL" -At -c "
     SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM aldeias),
            (SELECT count(*) FROM jogos), (SELECT count(*) FROM participacoes),
            (SELECT count(*) FROM transacoes),
            (SELECT COALESCE(SUM(saldo),0) FROM users),
            (SELECT COALESCE(SUM(valor),0) FROM transacoes);"
   # duplicados dos uniques (devem ser 0 grupos):
   psql "$DIRECT_DATABASE_URL" -At -c "
     SELECT count(*) FROM (SELECT 1 FROM numeros_vendidos
       GROUP BY \"jogoId\",\"numero\" HAVING count(*)>1) d;"
   ```
   Se `migrate status` mostrar um estado diferente do diagnosticado
   (24 aplicadas antigas, 0 locais), **PARAR** e re-diagnosticar.
2. **Aplicar a reconcile** statement-a-statement (autocommit; NUNCA embrulhar
   em BEGIN único — o `ALTER TYPE ... ADD VALUE` não corre em transacção).
   Registar **cada** statement e o seu resultado (`-a` faz echo no log):
   ```bash
   psql "$DIRECT_DATABASE_URL" -v ON_ERROR_STOP=1 -a \
     -o reconcile-run.log \
     -f prisma/migrations/20261215060000_reconcile_neon_legacy_schema/migration.sql
   tail -20 reconcile-run.log   # qualquer ERROR => PARAR (ver criterios abaixo)
   ```
   Locks: `ALTER TABLE` breves por tabela (ACCESS EXCLUSIVE); com os volumes
   actuais, segundos. A app começa a funcionar **já aqui** (o client já espera
   estas colunas; sem redeploy).
   - Em caso de **execução parcial** (interrupção): a migration é idempotente —
     basta reexecutar o mesmo comando; os blocos `DO` já aplicados são saltados
     pelos guards (provado em ambiente descartável: retomada preserva valores,
     sem duplicação).
3. **Verificar resíduo esperado** — o diff deve conter apenas os 2 DROPs
   recusados (isPublic/índice extra):
   ```bash
   npx prisma@6.19.3 migrate diff --from-url "$DIRECT_DATABASE_URL" \
     --to-schema-datamodel prisma/schema.postgres.prisma --script
   ```
   Se o diff mostrar **qualquer outra** diferença estrutural, **PARAR**: não
   reconciliar o histórico (passo 4) até a diferença estar explicada. Este
   diff é também a prova exigida antes de marcar migrations como aplicadas:
   só se marca `--applied` o que este diff prova estar presente.

3b. **Verificação dos valores financeiros** — repetir as contagens/somas do
   passo 1b já com as colunas `*Cents`:
   ```bash
   psql "$DIRECT_DATABASE_URL" -At -c "
     SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM aldeias),
            (SELECT count(*) FROM jogos), (SELECT count(*) FROM participacoes),
            (SELECT count(*) FROM transacoes),
            (SELECT COALESCE(SUM(\"saldoCents\"),0) FROM users),
            (SELECT COALESCE(SUM(\"valorCents\"),0) FROM transacoes);"
   ```
   Critério: contagens iguais às do passo 1b; somas em cents ==
   `ROUND(soma_float * 100)` do passo 1b (diferença de arredondamento por
   linha ≤ 0.5 cent por registo é a política herdada da `00000003` — registar
   a diferença observada; divergência maior => **PARAR** e investigar antes
   do passo 4).
4. **Reconciliar o histórico — procedimento isoladamente provado; produção
   continua BLOQUEADA até autorização expressa e pré-condições dos passos 1–3.**

   A estratégia de arquivo foi provada em PostgreSQL 16 descartável no workflow
   `.github/workflows/neon-migration-history-archive-pg16.yml`:
   - Run **49492230615 — SUCCESS**, commit
     `99dbd09e90b9e52cf89ef49f60173d820126e103`.
   - Simulou 24 linhas legadas e copiou-as para
     `migration_archive."_prisma_migrations_legacy_archive"`, num schema
     separado do schema aplicacional.
   - Comparou origem e arquivo nos dois sentidos com `EXCEPT ALL`, cobrindo
     todos os campos: id, checksum, nome, timestamps, logs, estado e
     `applied_steps_count`; zero diferenças.
   - Só depois removeu as 24 linhas sintéticas da tabela operacional, marcou
     as 10 migrations locais restantes como aplicadas e confirmou
     `prisma migrate status` com 11 migrations locais e 24 arquivadas.

   **Limite exacto da prova:** a base era descartável e as 24 linhas eram
   sintéticas. O workflow executou fisicamente o baseline e a migration de
   reconciliação antes de resolver as restantes migrations; não executou cada
   migration local intermédia individualmente, nem leu/copou linhas reais da
   Neon. A equivalência dos efeitos físicos na produção tem de ser demonstrada
   pelo diff estrutural do passo 3, pela verificação financeira 3b e pelos
   critérios pós-execução. A prova de arquivo não é backup da Neon.

   Procedimento em produção, apenas após autorização:
   - confirmar novamente que existem exactamente as 24 linhas legadas e zero
     migrations locais aplicadas;
   - criar o schema de arquivo e a tabela com
     `LIKE public."_prisma_migrations" INCLUDING ALL`;
   - copiar as 24 linhas legadas sem as alterar;
   - validar contagem e comparação bidireccional `EXCEPT ALL` de todas as
     colunas; qualquer diferença interrompe o procedimento;
   - só após correspondência exacta e backup recuperável, remover da tabela
     operacional apenas as linhas antigas identificadas e resolver as 11
     migrations locais como aplicadas, porque o baseline + reconcile e o diff
     do passo 3 demonstram o estado físico final;
   - executar `prisma migrate status` e confirmar 11 locais aplicadas, sem
     migrations pendentes ou falhadas.

   **Nenhum DELETE/INSERT/ALTER em `_prisma_migrations` foi executado na Neon.**
   O procedimento continua não autorizado para produção.

5. **Validar produção** (ver tabela abaixo) com conta de teste autorizada.

**Critérios de paragem imediata** (parar, não contornar; registar evidência):
- backup não legível/recuperável, ou host do endpoint contém `-pooler`;
- `migrate status` inicial diferente do diagnosticado;
- qualquer `ERROR` no `reconcile-run.log` que não seja repetível/inofensivo
  (interrupção reexecutável não é erro: reexecutar a migration inteira);
- diff do passo 3 com diferença além dos 2 DROPs recusados;
- contagens divergentes ou somas fora da política de arredondamento (3b);
- dúvida sobre a base de dados/projecto de destino.

| Verificação pós-reconciliação | Esperado |
|---|---|
| `GET /api/health` | HTTP 200 `healthy` |
| `GET /api/aldeias` | HTTP 200, sem P2022 nos logs |
| `GET /api/jogos?ativos=true` | HTTP 200, sem P2022 nos logs |
| `GET /api/eventos?publico=true` | HTTP 200, sem P2022 nos logs |
| `POST /api/auth/login` (conta de teste autorizada) | autenticação válida |
| `GET /api/auth/session` | sessão válida |
| `POST /api/auth/refresh` | renovação válida |
| Logs de runtime do deployment que recebeu o tráfego | zero P2022/P2021 |

Só com esta tabela verde se declara o incidente resolvido.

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
  não repetido nos relatórios). Estado verificado por nomes em 15/12/2026:
  `DATABASE_URL` presente em Production (tipo Config, criada há ~254 dias —
  sem evidência de alteração recente; a rotação **não é confirmável** por meios
  seguros sem expor valores, logo trata-se como **pendente**). Rodar no console
  Neon e actualizar a env `DATABASE_URL` na Vercel (Production) **antes** de a
  app perder acesso. A env actual usa endpoint pooler; a nova connection
  string deve também expor o endpoint directo para o plano acima.
- **`CRON_SECRET` em falta no ambiente Production** do projecto `aldeiasgame`
  (reconfirmado por nomes em 15/12/2026 via `vercel env ls production`:
  presentes apenas BLOB_*, DATABASE_URL, JWT_SECRET, NEXT_PUBLIC_APP_URL,
  NODE_ENV): sem ele os crons (euromilhões recorrentes, RGPD, limpeza de
  rate-limits/tokens) devolvem 401. Operação exacta: Vercel → projecto
  `aldeiasgame` → Settings → Environment Variables → Add New →
  `CRON_SECRET` = valor aleatório novo (Environment: Production) →
  redeploy. `STRIPE_*`/`MBWAY_*` também não estão no ambiente Production.
