# DATABASE — modelo de dados e operações

> Estado documentado no commit de referência `a4cd9271c3a70854fd4b086e041f210253de582c`. Esta página descreve o código e os runbooks existentes; não certifica o estado de uma base de dados externa.

## 1. Fonte de verdade e providers

- `prisma/schema.prisma` é a fonte de verdade do modelo Prisma e declara o provider `sqlite`.
- O ficheiro PostgreSQL é gerado por `scripts/gen-postgres-schema.js`, que substitui apenas `provider = "sqlite"` por `provider = "postgresql"`. O artefacto `prisma/schema.postgres.prisma` não está versionado na árvore consultada; deve ser gerado antes de operações PostgreSQL.
- O runtime de comercialização e as migrations activas destinam-se a PostgreSQL. A geração do schema derivado não converte tipos, relações ou semântica: alterações ao schema de origem têm de ser compatíveis com ambos os providers e validadas no CI.
- Versão Prisma declarada: 6.19.3. Não actualizar major version como parte de uma operação de schema sem plano e validação próprios.

## 2. Inventário do modelo

O schema de referência contém **49 modelos e 21 enums**. A baseline de PostgreSQL foi reportada pelo workflow de migrations com 52 tabelas aplicacionais; o número de tabelas SQL não deve ser confundido com o número de modelos Prisma.

### Domínios e modelos

| Domínio | Modelos |
| --- | --- |
| Identidade e autenticação | `User`, `PasswordReset`, `TwoFactorAuth`, `RefreshToken`, `LogAcesso` |
| Multi-tenant e configuração | `Aldeia`, `Plano`, `PendingAldeiaChange`, `PedidoEliminacao` |
| Eventos, jogos e participações | `Evento`, `Jogo`, `Aposta`, `Premio`, `Participacao`, `AlteracaoParticipacao`, `NumeroVendido`, `GrelhaEuromilhoes` |
| Sorteios e transparência | `Sorteio`, `VencedorSorteio`, `GameAnalytics` |
| Carteira e pagamentos | `Transacao`, `PedidoCarregamento`, `PosOperation`, `WebhookEvent`, `Venda`, `Comissao` |
| Caixa e cofre | `VendedorCashbox`, `VendedorCashboxTransaction`, `Vault`, `VaultTransaction`, `PedidoDepositoCofre`, `EntregaSaldo` |
| RBAC e auditoria | `Role`, `Permission`, `RolePermission`, `UserGlobalRole`, `UserAldeiaRole`, `UserPermission`, `AuditLog` |
| Comunicação e RGPD | `Notificacao`, `PushSubscription`, `PedidoNotificacao`, `Consentimento`, `DireitoEsquecimento` |
| Gamificação e limites | `Badge`, `UserBadge`, `UserLevel`, `GamificacaoEvento`, `RateLimit` |

Enums definidos no schema: `TipoTransacao`, `UserRole`, `TipoOrganizacao`, `NivelEnsino`, `EstadoEvento`, `TipoJogo`, `EstadoJogo`, `TipoPremio`, `MetodoPagamento`, `Recorrencia`, `EstadoPagamento`, `TipoNotificacao`, `RoleName`, `PermissionKey`, `EstadoPedido`, `EstadoEntrega`, `VaultTipo`, `VaultEstado`, `CashboxTipo`, `DepositoEstado` e `GrelhaEstado`.

Para nomes de campos, cardinalidades e relações exactas, consultar directamente `prisma/schema.prisma`; esta tabela é uma organização funcional, não um substituto do schema.

## 3. Tenancy e autorização ao nível dos dados

- `Aldeia` é o tenant principal. Eventos pertencem a uma aldeia; jogos ligam-se a eventos e podem também ter `aldeiaId`.
- `User.aldeiaId` é uma associação directa opcional, mas o modelo suporta associações e funções por aldeia através de `UserAldeiaRole`. Existem ainda funções globais e permissões explícitas.
- `UserAldeiaRole` tem unicidade composta `[userId, aldeiaId, roleId]`.
- `RolePermission`, `UserGlobalRole` e `UserPermission` representam a camada de autorização; a existência de uma relação na base de dados não dispensa validação tenant-aware na fronteira HTTP.
- Registos financeiros, participações e recursos de jogo devem ser consultados no contexto do tenant validado pelo handler/route. As foreign keys garantem referências, não autorização entre tenants.

## 4. Carteira, ledger e invariantes financeiros

- `User.saldo` é o saldo operacional da carteira; `Transacao` é o registo de movimentos. Não tratar a soma de transacções como automaticamente equivalente ao saldo sem considerar os tipos e fluxos contabilísticos definidos pelo código.
- `Transacao` inclui `valor`, `tipo`, `referencia`, `clientRequestId`, `requestHash`, método/estado e relação ao utilizador. O schema declara unicidade composta `[userId, clientRequestId]`.
- `PedidoCarregamento`, `PosOperation`, `WebhookEvent`, `Participacao`, `Venda`, `Comissao`, caixa e cofre mantêm registos distintos para operações e reconciliação.
- O saldo inicial criado por seeds com saldo positivo deve ter exactamente uma entrada `saldo_inicial`, com referência determinística `seed_inicial_<userId>`. O helper `prisma/seed-ledger.ts` usa inserção idempotente `ON CONFLICT DO NOTHING`; a migration activa `00000002_unique_saldo_inicial` cria o índice parcial correspondente.
- Os três pontos de entrada de seed executam o trabalho dentro de transacção interactiva (timeout 30 s, maxWait 5 s) e criam o ledger inicial na mesma transacção.
- O reconciliador `scripts/reconcile-seed-ledger.ts` exige `--dry-run` ou `--apply`, `SEED_LEDGER_RECONCILE_ALLOW=1` e bloqueia `NODE_ENV=production`. O modo apply escreve entradas em falta e AuditLogs; não o executar sem backup, revisão e autorização explícita.

### Precisão monetária — limitação a tratar

O schema Prisma contém campos monetários declarados como `Float` em modelos como `User.saldo`, `Transacao.valor`, preços, totais, comissões e saldos de caixa/cofre. `Float` é representação binária de vírgula flutuante e não é, por si só, uma representação decimal exacta de moeda. A documentação não assume que esta escolha seja financeiramente exacta. Antes de tráfego com dinheiro real, deve existir uma decisão técnica explícita e uma auditoria abrangente sobre representação em cêntimos inteiros ou `Decimal`, migração, arredondamentos, cálculos, APIs, relatórios e testes de reconciliação. Não alterar isoladamente um campo sem migrar e validar todos os consumidores.

## 5. Migrations PostgreSQL

A pasta activa `prisma/migrations/` contém três migrations, por esta ordem:

1. `00000000_baseline` — baseline gerada pelo Prisma CLI a partir do schema PostgreSQL derivado.
2. `00000001_add_saldo_inicial` — acrescenta `saldo_inicial` ao enum `TipoTransacao`.
3. `00000002_unique_saldo_inicial` — cria o índice UNIQUE parcial `transacoes_saldo_inicial_referencia_unique`.

As 25 migrations históricas foram preservadas em `prisma/migrations_archive/`; não fazem parte da sequência activa de deploy. `prisma/migrations/migration_lock.toml` declara PostgreSQL.

Comandos documentados para preparar e aplicar numa base PostgreSQL vazia:

```bash
node scripts/gen-postgres-schema.js
npx prisma@6.19.3 migrate deploy --schema prisma/schema.postgres.prisma
```

Não usar `prisma db pull` para substituir o schema de referência. Não usar `prisma migrate resolve` para contornar falhas. Não executar migrations na Neon actual descartável como se fosse uma migração de dados a preservar. O runbook prevê criar uma Neon nova e vazia, após confirmar um ponto de restauro da anterior.

## 6. Índices parciais e divergência documental

A auditoria de migrations lista cinco índices parciais de integridade: comissão, pagamento externo, carregamento, referência MB WAY de participação e pedido pendente de esquecimento. A política do seed-ledger acrescenta um sexto índice parcial: `transacoes_saldo_inicial_referencia_unique`.

Há uma inconsistência a resolver nos documentos operacionais existentes: `MIGRATIONS-RUNBOOK.md` pede seis resultados, mas a consulta SQL nele incluída lista apenas os cinco índices da auditoria e omite o índice do ledger inicial. `MIGRATIONS-AUDIT.md` também descreve cinco índices, enquanto `SEED-LEDGER.md` documenta o sexto. Até à correcção do runbook, validar explicitamente os seis nomes e a cláusula `WHERE`; não interpretar a consulta actual como prova dos seis.

A baseline deve conservar os cinco índices parciais documentados na auditoria, e a migration de ledger adiciona o sexto. A regeneração da baseline exige rever/repor os índices parciais que o Prisma schema não representa integralmente.

## 7. Seeds e dados de teste

Scripts declarados em `package.json`:

- `npm run db:seed` — `prisma/seed.ts`.
- `npm run db:seed:minimal` — `prisma/seed-minimal.ts`.
- `npm run db:seed:full` — `prisma/seed-full.ts`; também é o seed configurado em `package.json` para Prisma.

**Atenção:** `seed-full.ts` começa por apagar dados de várias tabelas e recria dados de demonstração. Executá-lo apenas numa base descartável, isolada e identificada. Nunca o executar contra produção ou uma base com dados que devam ser preservados.

A evidência registada em `docs/audit/SEED-LEDGER.md` reporta CI PostgreSQL 16 SUCCESS: 6 utilizadores com ledger no seed completo, 5 no seed normal e 5 no mínimo (16/16 sem divergências), além de testes dry-run/apply, concorrência e rerun. Esta evidência é de bases efémeras de CI, não de uma Neon de produção.

## 8. Backup, restore e reconciliação operacional

Os runbooks existentes estabelecem:

1. Criar e confirmar um restore point/backup recuperável antes de qualquer escrita operacional ou substituição de base.
2. Registar o identificador do projecto/branch e ponto de restauro, hora UTC e retenção; nunca registar connection strings.
3. Aplicar migrations numa base PostgreSQL 16 nova e vazia e verificar as três migrations concluídas.
4. Confirmar 21 enums, `TipoTransacao.saldo_inicial`, tabelas aplicacionais e os seis índices parciais (ver ressalva da secção 6).
5. Executar reconciliações primeiro em `--dry-run`, rever todos os candidatos e só depois considerar `--apply` com autorização expressa.
6. Executar smoke tests de autenticação, isolamento multi-tenant, saldo/ledger e pagamentos em modo de teste.
7. Guardar SHA, runs CI, resultados SQL e dos smoke tests no registo de release.

O runbook AG-004 é separado da reconciliação do ledger de seeds. A reconciliação de contadores históricos de jogos continua a exigir execução manual em produção; a evidência CI SQLite não lê nem altera a Neon real. O risco `RISK-AG004` indica que esta operação bloqueia comercialização até execução e revisão pelo responsável.

Não existe rollback automático das migrations PostgreSQL descrito nos runbooks. Em caso de falha, parar, preservar logs e usar o mecanismo de restore/PITR aprovado, avaliando perda de escritas posteriores e consistência com operações externas. Não improvisar rollback SQL parcial.

## 9. Verificações CI e limites

A documentação de auditoria regista validação automatizada em PostgreSQL 16 com aplicação das migrations activas desde uma base vazia, 21 enums, 52 tabelas, índices parciais e inserção/consulta de tipos de transacção. O workflow dedicado de seeds regista 16/16 utilizadores positivos com ledger inicial correspondente.

Estas verificações não demonstram:
- que a Neon actual ou futura foi migrada;
- que backups/restores foram efectivamente executados;
- que a reconciliação AG-004 foi aplicada em produção;
- que pagamentos Stripe/MB WAY foram testados com credenciais reais;
- que todos os campos monetários têm precisão decimal exacta;
- que cada rota aplica correctamente autorização multi-tenant.

## 10. Referências

- `prisma/schema.prisma`
- `prisma/migrations/`
- `prisma/migrations_archive/`
- `scripts/gen-postgres-schema.js`
- `prisma/seed.ts`, `prisma/seed-minimal.ts`, `prisma/seed-full.ts`, `prisma/seed-ledger.ts`
- `scripts/reconcile-seed-ledger.ts`
- `docs/audit/MIGRATIONS-AUDIT.md`
- `docs/audit/MIGRATIONS-RUNBOOK.md`
- `docs/audit/SEED-LEDGER.md`
- `docs/audit/AG004-RUNBOOK.md`
- `docs/audit/RISCOS.md`
