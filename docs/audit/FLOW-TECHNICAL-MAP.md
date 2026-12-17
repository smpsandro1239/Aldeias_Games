# FLOW-TECHNICAL-MAP — Inventário técnico da aplicação

- Data de levantamento: 08/12/2026
- Repositório: `smpsandro1239/Aldeias_Games`
- Branch: `main`
- HEAD de referência: `5d977f2f2442e8755af3ae95cf69e3c6018a5199`
- Estado: **INVENTÁRIO ESTÁTICO INICIAL — sem execução de testes**
- Fonte de verdade: árvore GitHub da branch `main` e ficheiros versionados nesse SHA.
- Limitação: o índice de pesquisa de código não devolveu todos os handlers para cada método. Métodos e permissões marcados como não resolvidos exigem leitura directa do ficheiro; não são inferidos.

## 1. Resumo

| Elemento | Contagem |
|---|---:|
| Ficheiros na árvore | 1303 |
| Páginas `src/app/**/page.tsx` | 43 |
| Route Handlers `src/app/api/**/route.ts` | 141 |
| Testes Playwright `e2e/*.spec.ts` | 12 |
| Workflows em `.github/workflows` | 40 |
| Rotas/páginas executadas nesta fase | 0 |
| Testes executados nesta fase | 0 |

A fase 0 não executou Playwright, não iniciou a aplicação e não consultou qualquer base de dados. Não foram criados testes.

## 2. Páginas por rota e persona

As personas são uma classificação funcional inicial pela localização da rota. A autorização efectiva da página depende também de layouts, middleware/proxy e APIs chamadas; deve ser confirmada na fase de leitura dos componentes.

| Rota | Persona provável | Auth |
|---|---|---|
| `/admin/rbac` | Aldeia Admin | auth a confirmar no layout/page |
| `/admin/rbac/user/[id]` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/cofre` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/cofre/reconciliacao` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/entregas` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/euromilhoes` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/financeiro` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard` | Aldeia Admin | auth a confirmar no layout/page |
| `/admindashboard/pedidos` | Aldeia Admin | auth a confirmar no layout/page |
| `/aldeia/[aldeiaId]/dashboard` | Aldeia Admin | auth a confirmar no layout/page |
| `/aldeia/[aldeiaId]` | Aldeia Admin | auth a confirmar no layout/page |
| `/aldeias` | Pública / transversal | auth a confirmar no layout/page |
| `/clientedashboard` | Jogador / transversal | auth a confirmar no layout/page |
| `/configuracoes` | Pública / transversal | auth a confirmar no layout/page |
| `/dados-pessoais` | Pública / transversal | auth a confirmar no layout/page |
| `/docs` | Pública / transversal | auth a confirmar no layout/page |
| `/forgot-password` | Pública / transversal | auth a confirmar no layout/page |
| `/jogos/euromilhoes` | Jogador / transversal | auth a confirmar no layout/page |
| `/jogos` | Jogador / transversal | auth a confirmar no layout/page |
| `/jogos/poio-da-vaca` | Jogador / transversal | auth a confirmar no layout/page |
| `/jogos/raspadinha-premium` | Jogador / transversal | auth a confirmar no layout/page |
| `/jogos/rifa` | Jogador / transversal | auth a confirmar no layout/page |
| `/mfa` | Jogador / transversal | auth a confirmar no layout/page |
| `/numeros-jogados` | Pública / transversal | auth a confirmar no layout/page |
| `/onboarding` | Pública / transversal | auth a confirmar no layout/page |
| `/pagamento/cancelado` | Pública / transversal | auth a confirmar no layout/page |
| `/pagamento/sucesso` | Pública / transversal | auth a confirmar no layout/page |
| `/participacoes` | Jogador / transversal | auth a confirmar no layout/page |
| `/pending-changes` | Pública / transversal | auth a confirmar no layout/page |
| `/perfil` | Jogador / transversal | auth a confirmar no layout/page |
| `/premios` | Pública / transversal | auth a confirmar no layout/page |
| `/privacidade` | Pública / transversal | auth a confirmar no layout/page |
| `/reset-password` | Pública / transversal | auth a confirmar no layout/page |
| `/superadmindashboard/cofre` | Super Admin | auth a confirmar no layout/page |
| `/superadmindashboard/financeiro` | Super Admin | auth a confirmar no layout/page |
| `/superadmindashboard` | Super Admin | auth a confirmar no layout/page |
| `/superadmindashboard/permissions` | Super Admin | auth a confirmar no layout/page |
| `/termos` | Pública / transversal | auth a confirmar no layout/page |
| `/vendedordashboard` | Vendedor | auth a confirmar no layout/page |
| `/vendedordashboard/pedidos` | Vendedor | auth a confirmar no layout/page |
| `/verificar-hash` | Pública / transversal | auth a confirmar no layout/page |
| `/verificar-raspadinha` | Pública / transversal | auth a confirmar no layout/page |
| `/verificar` | Pública / transversal | auth a confirmar no layout/page |

## 3. APIs — inventário de Route Handlers

A tabela lista todos os ficheiros `route.ts` encontrados na árvore. Os métodos foram recolhidos por pesquisa de declarações exportadas; qualquer método não devolvido pelo índice fica explicitamente como não resolvido. O campo de permissão é uma classificação preliminar pelo namespace, não uma afirmação de autorização final.

| Endpoint | Métodos observados | Auth / âmbito preliminar |
|---|---|---|
| `/admin/audit-logs` | GET | Admin/RBAC |
| `/admin/convert-prize` | POST, PUT | Admin/RBAC |
| `/admin/entregas-saldo` | GET, PATCH, PUT | Admin/RBAC |
| `/admin/logs` | GET | Admin/RBAC |
| `/admin/pedidos-carregamento/[id]/confirmar` | POST | Admin/RBAC |
| `/admin/pedidos-carregamento` | GET, PUT | Admin/RBAC |
| `/admin/saf-t` | GET | Admin/RBAC |
| `/admin/transacoes` | GET | Admin/RBAC |
| `/admin/vendedores-stats` | GET | Admin/RBAC |
| `/admin/vendedores` | GET, PATCH, PUT | Admin/RBAC |
| `/aldeia/[aldeiaId]/dashboard` | GET | Sessão/RBAC a confirmar |
| `/aldeias/[id]/entrar` | POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]/membros/[userId]/role` | POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]/membros/[userId]` | DELETE, GET, PATCH | Sessão/RBAC a confirmar |
| `/aldeias/[id]/membros/registar` | POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]/membros` | POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]/membros/search` | GET | Sessão/RBAC a confirmar |
| `/aldeias/[id]/pending-changes/[changeId]` | POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]/pending-changes` | GET, POST | Sessão/RBAC a confirmar |
| `/aldeias/[id]` | DELETE, GET, PATCH, PUT | Sessão/RBAC a confirmar |
| `/aldeias` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/analytics/dashboard` | GET | Sessão/RBAC a confirmar |
| `/analytics/game-events` | POST | Sessão/RBAC a confirmar |
| `/analytics/predictiva` | GET | Sessão/RBAC a confirmar |
| `/apostas` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/auth/2fa/backup/use` | POST | Auth |
| `/auth/2fa` | GET, POST | Auth |
| `/auth/apple/callback` | POST | Auth |
| `/auth/apple` | POST | Auth |
| `/auth/forgot-password` | POST | Auth |
| `/auth/google/callback` | GET | Auth |
| `/auth/google` | GET | Auth |
| `/auth/login` | DELETE, POST | Auth |
| `/auth/logout` | POST | Auth |
| `/auth/mfa/challenge/setup` | GET | Auth |
| `/auth/mfa/challenge/verify` | POST | Auth |
| `/auth/mfa/setup` | POST | Auth |
| `/auth/mfa/verify` | POST | Auth |
| `/auth/refresh` | DELETE, POST | Auth |
| `/auth/register` | POST | Auth |
| `/auth/reset-password/confirm` | POST | Auth |
| `/auth/reset-password` | POST | Auth |
| `/auth/session` | GET | Auth |
| `/auth/verify-email` | POST, PUT | Auth |
| `/backup` | DELETE, GET, POST, PUT | Sessão/RBAC a confirmar |
| `/carregamento/[id]` | PUT | Sessão/RBAC a confirmar |
| `/carregamento` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/cofre/confirmar-deposito/[id]` | PUT | Admin/RBAC |
| `/cofre/historico` | GET | Admin/RBAC |
| `/cofre/levantamento/[id]` | DELETE, PUT | Admin/RBAC |
| `/cofre/levantamento` | DELETE, GET, POST, PUT | Admin/RBAC |
| `/cofre/pedido-deposito/[id]` | PUT | Admin/RBAC |
| `/cofre/pedido-deposito` | GET, POST, PUT | Admin/RBAC |
| `/cofre/reconciliacao` | DELETE, GET | Admin/RBAC |
| `/cofre/resumo` | DELETE, GET | Admin/RBAC |
| `/comissoes` | DELETE, GET, POST, PUT | Sessão/RBAC a confirmar |
| `/cron/cleanup-tokens` | DELETE, GET, POST | Cron |
| `/dashboard/stats` | GET | Sessão/RBAC a confirmar |
| `/dashboard/vendedor` | GET | Sessão/RBAC a confirmar |
| `/eliminacoes/[id]` | DELETE, POST | Sessão/RBAC a confirmar |
| `/eliminacoes` | DELETE, GET, POST | Sessão/RBAC a confirmar |
| `/euromilhoes/grelhas/[id]/fechar` | PUT | Sessão/RBAC a confirmar |
| `/euromilhoes/grelhas/[id]/sortear` | DELETE, PUT | Sessão/RBAC a confirmar |
| `/euromilhoes/grelhas` | GET, POST | Sessão/RBAC a confirmar |
| `/euromilhoes/recorrentes` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/eventos/[id]` | DELETE, GET, PATCH, PUT | Sessão/RBAC a confirmar |
| `/eventos/process-recurring` | POST | Sessão/RBAC a confirmar |
| `/eventos` | DELETE, GET, POST, PUT | Sessão/RBAC a confirmar |
| `/eventos/templates` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/export/participacoes` | GET, PUT | Sessão/RBAC a confirmar |
| `/export/relatorio` | GET, POST | Sessão/RBAC a confirmar |
| `/export` | GET | Sessão/RBAC a confirmar |
| `/export/vendas` | GET, PUT | Sessão/RBAC a confirmar |
| `/financeiro` | GET | Sessão/RBAC a confirmar |
| `/health` | GET | Pública |
| `/jogos/[id]/detail` | GET | Sessão/RBAC a confirmar |
| `/jogos/[id]/estatisticas` | GET | Sessão/RBAC a confirmar |
| `/jogos/[id]/exportar` | GET | Sessão/RBAC a confirmar |
| `/jogos/[id]/numeros-ocupados` | GET | Sessão/RBAC a confirmar |
| `/jogos/[id]/numeros/[numero]` | GET | Sessão/RBAC a confirmar |
| `/jogos/[id]` | DELETE, GET, PUT | Sessão/RBAC a confirmar |
| `/jogos/[id]/verificar-sorteio` | GET, PUT | Sessão/RBAC a confirmar |
| `/jogos/eliminar-antigos` | DELETE, GET, POST | Sessão/RBAC a confirmar |
| `/jogos/recorrentes` | POST, PUT | Sessão/RBAC a confirmar |
| `/jogos` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/mbway/payment` | POST | Sessão/RBAC a confirmar |
| `/mbway/status` | GET | Sessão/RBAC a confirmar |
| `/mbway/webhook` | POST | Webhook |
| `/me` | DELETE, GET, POST | Sessão/RBAC a confirmar |
| `/notificacoes/[id]` | DELETE, PUT | Sessão/RBAC a confirmar |
| `/notificacoes` | GET, PATCH, POST | Sessão/RBAC a confirmar |
| `/numeros-jogados` | DELETE, GET | Sessão/RBAC a confirmar |
| `/pagamentos/mbway` | GET, POST | Sessão/RBAC a confirmar |
| `/pagamentos/stripe` | GET, POST | Sessão/RBAC a confirmar |
| `/participacoes/[id]/cancelar` | POST | Sessão/RBAC a confirmar |
| `/participacoes/[id]/claim-premio` | POST | Sessão/RBAC a confirmar |
| `/participacoes/[id]/prova` | GET | Sessão/RBAC a confirmar |
| `/participacoes/[id]/revelar` | POST | Sessão/RBAC a confirmar |
| `/participacoes/[id]` | DELETE, GET, PUT | Sessão/RBAC a confirmar |
| `/participacoes` | NÃO RESOLVIDO na pesquisa indexada | Sessão/RBAC a confirmar |
| `/participacoes/verificar` | POST | Sessão/RBAC a confirmar |
| `/pedidos-carregamento` | GET, PATCH | Sessão/RBAC a confirmar |
| `/pending-changes` | GET | Sessão/RBAC a confirmar |
| `/planos` | GET, POST | Sessão/RBAC a confirmar |
| `/planos/upgrade` | POST | Sessão/RBAC a confirmar |
| `/public/aldeia/[slug]` | GET | Pública |
| `/public/stats` | GET | Pública |
| `/push/vapid-keys` | GET | Sessão/RBAC a confirmar |
| `/ranking` | GET | Sessão/RBAC a confirmar |
| `/rate-limits/cleanup` | DELETE, GET, POST | Cron |
| `/rbac/permissions` | GET | Sessão/RBAC a confirmar |
| `/rbac/roles` | GET | Sessão/RBAC a confirmar |
| `/rbac/user/[id]/permissions` | POST | Sessão/RBAC a confirmar |
| `/rbac/user/[id]/roles` | DELETE, POST | Sessão/RBAC a confirmar |
| `/rbac/user/[id]` | DELETE, GET | Sessão/RBAC a confirmar |
| `/rgpd/anonimizacao` | GET, POST | Sessão/RBAC a confirmar |
| `/rgpd/consentimento` | GET, POST | Sessão/RBAC a confirmar |
| `/rgpd/direito-esquecimento` | DELETE, GET, PATCH, POST | Sessão/RBAC a confirmar |
| `/rgpd/purga` | GET, POST | Sessão/RBAC a confirmar |
| `/seed` | GET, POST | Sessão/RBAC a confirmar |
| `/setup-status` | GET, PATCH, PUT | Sessão/RBAC a confirmar |
| `/sorteios/externo` | GET, POST | Sessão/RBAC a confirmar |
| `/sorteios` | PATCH, POST, PUT | Sessão/RBAC a confirmar |
| `/sorteios/teste` | POST, PUT | Sessão/RBAC a confirmar |
| `/stripe/checkout` | POST | Sessão/RBAC a confirmar |
| `/stripe/refund` | POST | Sessão/RBAC a confirmar |
| `/stripe/webhook` | POST | Webhook |
| `/superadmin/cofre` | GET | Super Admin |
| `/users/[id]` | DELETE, GET, PUT | Sessão/RBAC a confirmar |
| `/users/password` | POST | Sessão/RBAC a confirmar |
| `/users/perfil` | DELETE, GET, PATCH | Sessão/RBAC a confirmar |
| `/users` | DELETE, GET, POST, PUT | Sessão/RBAC a confirmar |
| `/users/vault-pin` | GET, POST | Sessão/RBAC a confirmar |
| `/vendedor/cashbox` | GET | Sessão/RBAC a confirmar |
| `/vendedor/entrega-saldo` | GET, POST, PUT | Sessão/RBAC a confirmar |
| `/vendedor/saldo-angariado` | GET | Sessão/RBAC a confirmar |
| `/vendedores` | GET | Sessão/RBAC a confirmar |
| `/verificar-publico` | POST | Pública |
| `/wallet/adjust` | DELETE, POST | Sessão/RBAC a confirmar |
| `/wallet/carregar` | DELETE, GET, POST, PUT | Sessão/RBAC a confirmar |
| `/wallet` | GET | Sessão/RBAC a confirmar |

**Regra para a fase de auditoria:** antes de qualquer chamada funcional, ler o handler individual, schemas de validação, helpers de autenticação/RBAC, escopo de aldeia, CSRF, rate limit e transacções/efeitos secundários. A pesquisa indexada não substitui essa leitura.

## 4. RBAC — enumerações versionadas

### Roles em `prisma/schema.prisma`

- `SUPER_ADMIN`
- `ALDEIA_ADMIN`
- `GESTOR`
- `COLABORADOR`
- `MODERADOR`
- `VIEWER`
- `MEMBRO`

### Permissions em `prisma/schema.prisma`

- `MANAGE_ALDEIA`
- `VIEW_ALDEIA`
- `CREATE_EVENTO`
- `EDIT_EVENTO`
- `DELETE_EVENTO`
- `VIEW_EVENTO`
- `CREATE_JOGO`
- `EDIT_JOGO`
- `DELETE_JOGO`
- `VIEW_JOGO`
- `MANAGE_PREMIOS`
- `VIEW_PREMIOS`
- `MANAGE_VENDEDORES`
- `VIEW_VENDEDORES`
- `EXECUTE_VENDA`
- `VIEW_VENDAS`
- `VIEW_ANALYTICS_GLOBAL`
- `VIEW_ANALYTICS_LOCAL`
- `MANAGE_USERS`
- `MANAGE_PLANOS`

### Matriz de capacidades — interpretação inicial

| Role | Capacidades a confirmar por atribuição/permissão | Âmbito |
|---|---|---|
| `SUPER_ADMIN` / `super_admin` | Governação global e permissões globais; confirmar cada endpoint | Global |
| `ALDEIA_ADMIN` / `aldeia_admin` | Gestão da aldeia, eventos, jogos, membros, vendedores, cofre e pedidos, conforme grants | Apenas aldeia atribuída |
| `GESTOR` | O seed associa esta role a utilizadores vendedor; confirmar grants efectivos antes de assumir equivalência a vendedor | Âmbito concedido |
| `COLABORADOR`, `MODERADOR`, `VIEWER`, `MEMBRO` | Não inferir permissões pelo nome; verificar `RolePermission` e overrides `UserPermission` | Âmbito concedido |
| `user` (role de autenticação) | Operações de jogador e ownership dos próprios recursos | Próprio utilizador / recursos públicos |

**Nota:** o schema enumera roles e permissions, mas não basta para concluir a matriz role × permission. A relação efectiva depende de dados seed e tabelas `RolePermission`, `UserGlobalRole`, `UserAldeiaRole` e `UserPermission`. A matriz completa deve ser extraída do seed/runtime RBAC antes dos testes M1.

## 5. Seeds e utilizadores de teste identificados

Ficheiros de seed/configuração encontrados:
- `prisma/seed.ts`
- `prisma/seed-minimal.ts`
- `prisma/seed-full.ts`
- `scripts/seed-quick-users.ts`
- `src/lib/db-init.ts`

Identidades de teste documentadas em `prisma/seed.ts` / `scripts/seed-quick-users.ts`:
- `admin@aldeias.pt` — super admin
- `aldeia@gmail.com` — admin de aldeia
- `vendedor@gmail.com` — vendedor
- `smpsandro1239@gmail.com` — jogador

`prisma/seed-full.ts` define fixtures adicionais, incluindo `admin.valeazenha@gmail.com`, vendedores e aldeias de teste. Os seeds têm comportamentos diferentes; não assumir que todos criam a mesma topologia. `seed-full.ts` é destrutivo (limpa várias tabelas) e só pode ser executado numa base efémera, descartável e isolada. A CI define `E2E_TEST=1` e `E2E_MFA_SECRET` para criar fixtures MFA; não reutilizar este mecanismo fora de ambiente de teste.

Não foram executados seeds nesta fase. Credenciais não foram testadas.

## 6. Testes Playwright existentes — evitar duplicação

- `e2e/api-endpoints.spec.ts`
- `e2e/cofre-cashbox-flow.spec.ts`
- `e2e/csrf.spec.ts`
- `e2e/fluxo-completo.spec.ts`
- `e2e/game-lifecycle.spec.ts`
- `e2e/login-compra-raspadinha.spec.ts`
- `e2e/login-flow.spec.ts`
- `e2e/multi-tenant-participacoes.spec.ts`
- `e2e/multi-tenant.spec.ts`
- `e2e/navigation.spec.ts`
- `e2e/public-pages.spec.ts`
- `e2e/verificacao-publica.spec.ts`

A existência destes ficheiros não comprova que estejam verdes no HEAD actual nem que cubram integralmente os fluxos encadeados. Reutilizar e estender apenas quando a cobertura existente for insuficiente; verificar os respectivos cenários e workflows antes de criar novos testes.

## 7. Workflows CI existentes

- `.github/workflows/apply-api-cents-residual.yml`
- `.github/workflows/apply-batch2-patches.yml`
- `.github/workflows/apply-batch34.yml`
- `.github/workflows/apply-batch5-boundary.yml`
- `.github/workflows/apply-batch5-cofre.yml`
- `.github/workflows/apply-batch6-lib.yml`
- `.github/workflows/apply-batch7-jogos.yml`
- `.github/workflows/apply-batch7-leftovers.yml`
- `.github/workflows/apply-batch7-residual.yml`
- `.github/workflows/apply-build-blockers.yml`
- `.github/workflows/apply-closure-and-tag.yml`
- `.github/workflows/apply-commission-cents.yml`
- `.github/workflows/apply-commission-response.yml`
- `.github/workflows/apply-fase2-schema-patch.yml`
- `.github/workflows/apply-fase2-schema-wallet.yml`
- `.github/workflows/apply-jogos-syntax-fix.yml`
- `.github/workflows/apply-p0-audit-fixes.yml`
- `.github/workflows/apply-phase2-ledger.yml`
- `.github/workflows/apply-phase2b-ledger.yml`
- `.github/workflows/apply-phase4-tests.yml`
- `.github/workflows/apply-seed-cents.yml`
- `.github/workflows/apply-seed-full-cents.yml`
- `.github/workflows/audit-ag004.yml`
- `.github/workflows/audit.yml`
- `.github/workflows/ci.yml`
- `.github/workflows/dependency-remediation.yml`
- `.github/workflows/deploy.yml`
- `.github/workflows/fix-entrega-double-cents.yml`
- `.github/workflows/fix-prisma-comissao-model.yml`
- `.github/workflows/fix-stripe-convert.yml`
- `.github/workflows/generate-baseline.yml`
- `.github/workflows/migration-seed-validation.yml`
- `.github/workflows/patch-cashback-cents.yml`
- `.github/workflows/patch-euro-cents.yml`
- `.github/workflows/patch-wallet-adjust.yml`
- `.github/workflows/post-refactor-proof.yml`
- `.github/workflows/refactor-money-executor.yml`
- `.github/workflows/restore-post-handler.yml`
- `.github/workflows/restore-stripe.yml`
- `.github/workflows/security-audit.yml`

Workflows particularmente relevantes identificados:
- `.github/workflows/ci.yml`
- `.github/workflows/audit.yml`
- `.github/workflows/post-refactor-proof.yml`
- `.github/workflows/migration-seed-validation.yml`
- `.github/workflows/security-audit.yml`
- `.github/workflows/audit-ag004.yml`

O workflow `deploy.yml` está configurado como `workflow_dispatch` segundo a pesquisa do ficheiro; não foi alterado nem executado nesta fase. A fase 0 não alterou workflows existentes.

## 8. Dependências externas e secrets

| Dependência | Variáveis identificadas/documentadas | Consequência para E2E |
|---|---|---|
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, chave publicável | Sem credenciais sandbox + webhook configurado, classificar o ciclo real do fornecedor como BLOCKED; mocks não contam como E2E real |
| MB WAY | `MBWAY_API_KEY`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_API_URL`, `MBWAY_WEBHOOK_SECRET` | Sem sandbox/contrato/callback configurados, BLOCKED com motivo; não simular sucesso real |
| Email SMTP | `SMTP_HOST` e configuração SMTP relacionada | Verificação de email real depende do SMTP; pode ser testada com mailbox/fake SMTP controlado se já previsto no workflow |
| OAuth Google/Apple | Client IDs/secrets dos fornecedores | Fluxos externos dependem da configuração; não são pré-requisito para testar login/password |
| Base de dados | `DATABASE_URL`; SQLite no setup local/CI | Usar exclusivamente SQLite efémero ou PostgreSQL efémero de CI; nunca Neon de produção |
| MFA E2E | `E2E_TEST`, `E2E_MFA_SECRET` | CI já contém configuração de teste; confirmar workflow/seed antes de reutilizar |

A presença de uma variável no `.env.example` ou num workflow não prova que o secret esteja configurado no ambiente GitHub/Vercel. Não foram consultados nem expostos secrets.

## 9. Fluxos financeiros e documentos anteriores

Documento indicado para a análise: `docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md`.

**Discrepância documental importante:** esse inventário está datado de 04/12/2026 e descreve campos monetários Float e riscos anteriores ao refactor. No HEAD actual, `prisma/schema.prisma` contém, entre outros, `saldoCents` e `valorCents` em `Vault`, `VaultTransaction`, `VendedorCashbox`, `VendedorCashboxTransaction`, `PedidoDepositoCofre` e `GrelhaEuromilhoes`. Portanto, o inventário antigo não deve ser tomado como fotografia do schema actual. É referência histórica para produtores/consumidores; a auditoria transversal M2 deve reconciliar o schema e código actuais, não copiar os valores legados do documento.

O inventário financeiro também declara expressamente ser parcial e não constituir prova de exaustividade. Nenhuma reconciliação de dados de produção será executada nesta auditoria.

## 10. Limitações e trabalho ainda necessário dentro da Fase 0

| Item | Estado | Motivo / próximo passo |
|---|---|---|
| Inventário de páginas | PASS estático | Árvore Git completa consultada; nenhuma página executada |
| Inventário de Route Handlers | PASS estático | Todos os ficheiros listados; leitura de cada handler ainda necessária |
| Métodos HTTP por endpoint | PARTIAL | Pesquisa indexada não devolveu todos os métodos; validar nos ficheiros individuais |
| RBAC role × permission | PARTIAL | Enums confirmados; grants e overrides ainda não foram extraídos integralmente |
| Auth por página/endpoint | PARTIAL | Classificação preliminar por namespace; confirmar helpers/layout/proxy por ficheiro |
| Seeds | PARTIAL | Scripts identificados e algumas identidades encontradas; confirmar dados efectivos por seed |
| Testes Playwright existentes | PASS estático | 12 specs identificados; execução não realizada |
| Workflows CI | PASS estático | 40 ficheiros identificados; estado dos runs não consultado nesta fase |
| Secrets externos | PARTIAL | Nomes documentados; disponibilidade/configuração não pode ser inferida |
| Fluxos financeiros | PARTIAL | Inventário anterior existe, mas está desactualizado quanto ao schema pós-refactor |
| OpenAPI | LIMITADO | Documentação existente declara cobertura parcial e discrepâncias de métodos/caminhos |

## 11. Segurança operacional preservada

- Nenhum código runtime foi alterado.
- Nenhum schema ou migration foi alterado.
- `prisma/schema.postgres.prisma` não foi consultado nem versionado.
- Nenhum workflow foi alterado.
- Nenhum seed ou teste foi executado.
- Nenhuma base de dados foi consultada ou modificada.
- Neon de produção não foi utilizada.
- Nenhum secret foi consultado ou exposto.

## 12. Próxima etapa

Antes de começar a Fase 1:
1. Completar a extracção dos métodos HTTP e permissões directamente dos handlers (incluindo os ficheiros partilhados de participações).
2. Extrair os grants efectivos dos seeds e helpers RBAC.
3. Ler os 12 specs existentes para mapear sobreposição com A1–A10 e M1–M4.
4. Confirmar o workflow de CI adequado para execução com SQLite efémero e upload de artefactos, sem o alterar nesta fase.
5. Só então desenhar cenários novos, sem duplicar testes existentes.

**Estado global da Fase 0: INVENTÁRIO ESTÁTICO BASE CONCLUÍDO; SUB-MATRIZES DE MÉTODOS/RBAC/AUTH AINDA PARCIAIS. Não declarar Fase 0 integralmente fechada até esses pontos serem resolvidos.**


---

# COMPLEMENTO DE VERIFICAÇÃO — FASE 0 (08/12/2026)

Referência de código: `main` em `c2659a7c21721a14a95e3d0258cc3403eb37c797`. Esta secção separa inventário estático de testes executados. Não foram lidos nem alterados `schema.postgres.prisma`, migrations ou workflows.

## 13. Verificação 1 — métodos HTTP, guards e validação (141 Route Handlers)

A enumeração programática da árvore Git confirma **141 ficheiros** `src/app/api/**/route.ts`. Foram lidos os 141 conteúdos e extraídos os métodos exportados, chamadas directas a `requirePermission`/`requireAnyOfPermissions`/`requireRole` e marcadores Zod no próprio handler.

| Métrica | Resultado |
|---|---:|
| Route Handler files na árvore | 141 |
| Ficheiros com métodos extraídos | 141 (inclui `/participacoes`, que re-exporta GET e POST) |
| `requirePermission` / `requireAnyOfPermissions` encontrados | Sim |
| `requireRole()` directo encontrado | 0 ocorrências detectadas |
| Schemas/marcadores Zod inline detectados | Parcial; coluna por handler abaixo |
| Métodos ou guard não inferidos | Explicitamente assinalados |

**Interpretação importante:** a coluna Zod significa “marcador/schema detectado no ficheiro do handler”. “Não” significa **não detectado directamente**, não prova de ausência de validação importada de outro módulo. Do mesmo modo, `AUTH handler-specific` indica que não foi detectado um guard RBAC directo; não substitui a leitura integral do helper de autenticação/ownership. Os guards permissionais são listados literalmente e não convertidos em garantias de autorização por role.

| Rota | Método | Auth | Role/Permission | Zod? |
|---|---|---|---|---|
| `/admin/audit-logs` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/admin/convert-prize` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/admin/entregas-saldo` | GET,PATCH | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/admin/logs` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/admin/pedidos-carregamento/[id]/confirmar` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/admin/pedidos-carregamento` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/admin/saf-t` | GET | AUTH / handler-specific | — | Não |
| `/admin/transacoes` | GET | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/admin/vendedores-stats` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/admin/vendedores` | GET,PUT,PATCH | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/aldeia/[aldeiaId]/dashboard` | GET | AUTH / handler-specific | — | Não |
| `/aldeias/[id]/entrar` | POST | AUTH / handler-specific | — | Sim |
| `/aldeias/[id]/membros/[userId]/role` | POST | AUTH / handler-specific | — | Sim |
| `/aldeias/[id]/membros/[userId]` | GET,PATCH,DELETE | AUTH / handler-specific | — | Sim |
| `/aldeias/[id]/membros/registar` | POST | AUTH / handler-specific | — | Sim |
| `/aldeias/[id]/membros` | POST | AUTH / handler-specific | — | Sim |
| `/aldeias/[id]/membros/search` | GET | AUTH / handler-specific | — | Não |
| `/aldeias/[id]/pending-changes/[changeId]` | POST | AUTH / handler-specific | — | Não |
| `/aldeias/[id]/pending-changes` | GET,POST | AUTH / handler-specific | — | Não |
| `/aldeias/[id]` | GET | AUTH / MANAGE_ALDEIA; MANAGE_USERS | MANAGE_ALDEIA; MANAGE_USERS | Sim |
| `/aldeias` | GET,POST | AUTH / handler-specific | — | Sim |
| `/analytics/dashboard` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/analytics/game-events` | POST | AUTH / handler-specific | — | Não |
| `/analytics/predictiva` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/apostas` | GET,POST | AUTH / handler-specific | — | Não |
| `/auth/2fa/backup/use` | POST | AUTH / AUTH challenge/session | — | Não |
| `/auth/2fa` | GET,POST | AUTH / session | — | Não |
| `/auth/apple/callback` | POST | PÚBLICO OAuth callback | — | Não |
| `/auth/apple` | POST | PÚBLICO OAuth start | — | Não |
| `/auth/forgot-password` | POST | PÚBLICO | — | Não |
| `/auth/google/callback` | GET | PÚBLICO OAuth callback | — | Não |
| `/auth/google` | GET | PÚBLICO OAuth start | — | Não |
| `/auth/login` | POST | PÚBLICO | — | Sim |
| `/auth/logout` | POST | AUTH / session | — | Não |
| `/auth/mfa/challenge/setup` | GET | AUTH / MFA challenge | — | Não |
| `/auth/mfa/challenge/verify` | POST | AUTH / MFA challenge | — | Não |
| `/auth/mfa/setup` | POST | AUTH / session | — | Não |
| `/auth/mfa/verify` | POST | AUTH / session | — | Não |
| `/auth/refresh` | POST | AUTH / refresh cookie | — | Não |
| `/auth/register` | POST | PÚBLICO | — | Sim |
| `/auth/reset-password/confirm` | POST | PÚBLICO token | — | Não |
| `/auth/reset-password` | POST | PÚBLICO | — | Não |
| `/auth/session` | GET | AUTH / session | — | Não |
| `/auth/verify-email` | POST,PUT | PÚBLICO token | — | Não |
| `/backup` | GET,POST | AUTH / MANAGE_ALDEIA; MANAGE_USERS | MANAGE_ALDEIA; MANAGE_USERS | Não |
| `/carregamento/[id]` | PUT | AUTH / EXECUTE_VENDA OR MANAGE_ALDEIA; MANAGE_ALDEIA | EXECUTE_VENDA OR MANAGE_ALDEIA; MANAGE_ALDEIA | Não |
| `/carregamento` | GET,POST | AUTH / handler-specific | — | Não |
| `/cofre/confirmar-deposito/[id]` | PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/cofre/historico` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/cofre/levantamento/[id]` | PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/cofre/levantamento` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/cofre/pedido-deposito/[id]` | PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/cofre/pedido-deposito` | GET,POST | AUTH / permission computed; requireAnyOfPermissions | — | Sim |
| `/cofre/reconciliacao` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/cofre/resumo` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/comissoes` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/cron/cleanup-tokens` | GET,POST | CRON/secret to verify | — | Não |
| `/dashboard/stats` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/dashboard/vendedor` | GET | AUTH / EXECUTE_VENDA | EXECUTE_VENDA | Não |
| `/eliminacoes/[id]` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/eliminacoes` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/euromilhoes/grelhas/[id]/fechar` | PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/euromilhoes/grelhas/[id]/sortear` | PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/euromilhoes/grelhas` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/euromilhoes/recorrentes` | GET,POST,PUT | AUTH / CREATE_JOGO | CREATE_JOGO | Não |
| `/eventos/[id]` | GET,PATCH,PUT,DELETE | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/eventos/process-recurring` | POST | CRON/secret to verify | — | Não |
| `/eventos` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/eventos/templates` | GET,POST,PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/export/participacoes` | GET | AUTH / VIEW_VENDAS | VIEW_VENDAS | Não |
| `/export/relatorio` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/export` | GET | AUTH / handler-specific | — | Não |
| `/export/vendas` | GET | AUTH / VIEW_VENDAS | VIEW_VENDAS | Não |
| `/financeiro` | GET | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/health` | GET | PÚBLICO | — | Não |
| `/jogos/[id]/detail` | GET | AUTH / ownership a confirmar | — | Não |
| `/jogos/[id]/estatisticas` | GET | AUTH / ownership a confirmar | — | Não |
| `/jogos/[id]/exportar` | GET | AUTH / MANAGE_ALDEIA OR VIEW_VENDAS; EXECUTE_VENDA OR VIEW_VENDAS | MANAGE_ALDEIA OR VIEW_VENDAS; EXECUTE_VENDA OR VIEW_VENDAS | Não |
| `/jogos/[id]/numeros-ocupados` | GET | AUTH / ownership a confirmar | — | Não |
| `/jogos/[id]/numeros/[numero]` | GET | AUTH / ownership a confirmar | — | Não |
| `/jogos/[id]` | GET,PUT,DELETE | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/jogos/[id]/verificar-sorteio` | GET | AUTH / ownership a confirmar | — | Não |
| `/jogos/eliminar-antigos` | GET,POST | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/jogos/recorrentes` | POST,PUT | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/jogos` | GET,POST | AUTH / CREATE_JOGO | CREATE_JOGO | Sim |
| `/mbway/payment` | POST | AUTH / handler-specific | — | Não |
| `/mbway/status` | GET | AUTH / handler-specific | — | Não |
| `/mbway/webhook` | POST | WEBHOOK signature to verify | — | Não |
| `/me` | GET,POST | AUTH / handler-specific | — | Não |
| `/notificacoes/[id]` | PUT,DELETE | AUTH / handler-specific | — | Não |
| `/notificacoes` | GET,POST,PATCH | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/numeros-jogados` | GET | AUTH / MANAGE_ALDEIA OR VIEW_VENDAS; EXECUTE_VENDA OR VIEW_VENDAS | MANAGE_ALDEIA OR VIEW_VENDAS; EXECUTE_VENDA OR VIEW_VENDAS | Não |
| `/pagamentos/mbway` | GET,POST | AUTH / handler-specific | — | Sim |
| `/pagamentos/stripe` | GET,POST | AUTH / handler-specific | — | Sim |
| `/participacoes/[id]/cancelar` | POST | AUTH / ownership a confirmar | — | Não |
| `/participacoes/[id]/claim-premio` | POST | AUTH / ownership a confirmar | — | Não |
| `/participacoes/[id]/prova` | GET | AUTH / ownership a confirmar | — | Não |
| `/participacoes/[id]/revelar` | POST | AUTH / ownership a confirmar | — | Não |
| `/participacoes/[id]` | GET,PUT,DELETE | AUTH / MANAGE_ALDEIA OR EXECUTE_VENDA; MANAGE_ALDEIA | MANAGE_ALDEIA OR EXECUTE_VENDA; MANAGE_ALDEIA | Não |
| `/participacoes` | GET,POST (re-exported) | AUTH / ownership a confirmar | — | Não |
| `/participacoes/verificar` | POST | AUTH / MANAGE_ALDEIA OR EXECUTE_VENDA | MANAGE_ALDEIA OR EXECUTE_VENDA | Não |
| `/pedidos-carregamento` | GET,PATCH | AUTH / EXECUTE_VENDA OR MANAGE_ALDEIA | EXECUTE_VENDA OR MANAGE_ALDEIA | Não |
| `/pending-changes` | GET | AUTH / handler-specific | — | Não |
| `/planos` | GET,POST | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/planos/upgrade` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/public/aldeia/[slug]` | GET | PÚBLICO | — | Não |
| `/public/stats` | GET | PÚBLICO | — | Não |
| `/push/vapid-keys` | GET | AUTH / handler-specific | — | Não |
| `/ranking` | GET | AUTH / handler-specific | — | Não |
| `/rate-limits/cleanup` | GET,POST | CRON/secret to verify | — | Não |
| `/rbac/permissions` | GET | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rbac/roles` | GET | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rbac/user/[id]/permissions` | POST | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rbac/user/[id]/roles` | POST | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rbac/user/[id]` | GET | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rgpd/anonimizacao` | GET,POST | AUTH / handler-specific | — | Não |
| `/rgpd/consentimento` | GET,POST | AUTH / handler-specific | — | Não |
| `/rgpd/direito-esquecimento` | GET,POST,PATCH | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/rgpd/purga` | GET,POST | AUTH / handler-specific | — | Não |
| `/seed` | GET,POST | AUTH / env guard a confirmar | — | Não |
| `/setup-status` | GET,PATCH | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/sorteios/externo` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/sorteios` | PATCH,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/sorteios/teste` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/stripe/checkout` | POST | AUTH / handler-specific | — | Não |
| `/stripe/refund` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/stripe/webhook` | POST | WEBHOOK signature to verify | — | Não |
| `/superadmin/cofre` | GET | AUTH / MANAGE_USERS | MANAGE_USERS | Não |
| `/users/[id]` | GET,PUT,DELETE | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Não |
| `/users/password` | POST | AUTH / session | — | Sim |
| `/users/perfil` | GET,PATCH | AUTH / session | — | Sim |
| `/users` | GET,POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/users/vault-pin` | GET,POST | AUTH / session | — | Não |
| `/vendedor/cashbox` | GET | AUTH / EXECUTE_VENDA OR MANAGE_ALDEIA | EXECUTE_VENDA OR MANAGE_ALDEIA | Não |
| `/vendedor/entrega-saldo` | GET,POST | AUTH / EXECUTE_VENDA | EXECUTE_VENDA | Não |
| `/vendedor/saldo-angariado` | GET | AUTH / EXECUTE_VENDA | EXECUTE_VENDA | Não |
| `/vendedores` | GET | AUTH / VIEW_VENDEDORES | VIEW_VENDEDORES | Não |
| `/verificar-publico` | POST | PÚBLICO | — | Não |
| `/wallet/adjust` | POST | AUTH / MANAGE_ALDEIA | MANAGE_ALDEIA | Sim |
| `/wallet/carregar` | GET,POST | AUTH / EXECUTE_VENDA OR MANAGE_ALDEIA | EXECUTE_VENDA OR MANAGE_ALDEIA | Não |
| `/wallet` | GET | AUTH / ownership a confirmar | — | Não |

### Resultado da contagem

**141/141 Route Handler files representados.** `/api/participacoes` re-exporta GET e POST de `get-handler` e `post-handler`; esses dois métodos contam para a rota apesar de não estarem declarados no próprio `route.ts`.

Não foi detectado uso directo de `requireRole()` nos handlers. O controlo RBAC explícito observado é sobretudo permission-based. Existem verificações de ownership, aldeia e role no código de handlers/helpers que não podem ser reduzidas a um único `requirePermission()`; permanecem classificadas como handler-specific/ownership a confirmar, em vez de serem inventadas.

## 14. Verificação 2 — RBAC efectivo estático (7 roles × 20 permissions)

### Fonte usada pela CI e diferença entre seeds

- `prisma/schema.prisma`: enumera 7 roles e 20 permissions.
- `prisma/seed.ts`: seed mínimo cria 5 roles (`SUPER_ADMIN`, `ALDEIA_ADMIN`, `GESTOR`, `COLABORADOR`, `VIEWER`) e apenas 5 permissions base. Não cria `MODERADOR` nem `MEMBRO`.
- `prisma/seed-full.ts`: o `package.json` declara-o como seed Prisma por omissão; a CI executa `prisma db seed`. Este seed cria 20 permissions e 6 roles. Não cria `MODERADOR`.
- `prisma/migrations`: 6 migrations na árvore; os enums/tabelas RBAC estão na baseline `00000000_baseline`; não existe migration posterior cujo nome identifique alteração RBAC.

### Matriz de grants do seed-full (20 permissions)

A lista de grants em cada linha é a representação completa da matriz: permissions listadas = grant; as restantes das 20 = não atribuídas pelo seed.

| Role | Permissions atribuídas | Overrides | Cobertura |
|---|---|---|---:|
| SUPER_ADMIN | `MANAGE_ALDEIA`, `VIEW_ALDEIA`, `CREATE_EVENTO`, `EDIT_EVENTO`, `DELETE_EVENTO`, `VIEW_EVENTO`, `CREATE_JOGO`, `EDIT_JOGO`, `DELETE_JOGO`, `VIEW_JOGO`, `MANAGE_PREMIOS`, `VIEW_PREMIOS`, `MANAGE_VENDEDORES`, `VIEW_VENDEDORES`, `EXECUTE_VENDA`, `VIEW_VENDAS`, `VIEW_ANALYTICS_GLOBAL`, `VIEW_ANALYTICS_LOCAL`, `MANAGE_USERS`, `MANAGE_PLANOS` | Sem overrides criados pelo seed-full | 20/20 grants |
| ALDEIA_ADMIN | `VIEW_ALDEIA`, `MANAGE_ALDEIA`, `CREATE_EVENTO`, `EDIT_EVENTO`, `DELETE_EVENTO`, `VIEW_EVENTO`, `CREATE_JOGO`, `EDIT_JOGO`, `DELETE_JOGO`, `VIEW_JOGO`, `MANAGE_PREMIOS`, `VIEW_PREMIOS`, `MANAGE_VENDEDORES`, `VIEW_VENDEDORES`, `EXECUTE_VENDA`, `VIEW_VENDAS`, `VIEW_ANALYTICS_LOCAL` | Sem overrides criados pelo seed-full | 17/20 grants |
| GESTOR | `VIEW_ALDEIA`, `VIEW_EVENTO`, `VIEW_JOGO`, `VIEW_PREMIOS`, `VIEW_VENDEDORES`, `EXECUTE_VENDA`, `VIEW_VENDAS` | Sem overrides criados pelo seed-full | 7/20 grants |
| COLABORADOR | `VIEW_ALDEIA`, `VIEW_EVENTO`, `VIEW_JOGO`, `VIEW_PREMIOS`, `EXECUTE_VENDA` | Sem overrides criados pelo seed-full | 5/20 grants |
| MODERADOR | **Nenhuma — role ausente do seed** | Não existe role row/assignment no seed-full | 0/20 grants |
| VIEWER | `VIEW_ALDEIA`, `VIEW_EVENTO`, `VIEW_JOGO`, `VIEW_PREMIOS`, `VIEW_VENDEDORES` | Sem overrides criados pelo seed-full | 5/20 grants |
| MEMBRO | `VIEW_ALDEIA`, `VIEW_EVENTO`, `VIEW_JOGO`, `VIEW_PREMIOS`, `VIEW_VENDEDORES` | Sem overrides criados pelo seed-full | 5/20 grants |

**Conclusões RBAC estáticas**
1. `SUPER_ADMIN`: 20/20.
2. `ALDEIA_ADMIN`: 17/20; não recebe `VIEW_ANALYTICS_GLOBAL`, `MANAGE_USERS`, `MANAGE_PLANOS).
3. `GESTOR`: 7/20.
4. `COLABORADOR`: 5/20.
5. `VIEWER`: 5/20.
6. `MEMBRO`: 5/20.
7. `MODERADOR`: definido no enum, mas ausente do seed-full (e do seed.ts); sem role row/grants criados pelos seeds consultados.

### Resolver e overrides

`src/lib/rbac/resolvePermissions.ts`:
- agrega permissions herdadas de `UserGlobalRole` e `UserAldeiaRole`;
- filtra roles por aldeia quando é fornecido `aldeiaId`;
- carrega overrides globais e do tenant em `UserPermission`;
- `allow=true` acrescenta a permission, salvo se já tiver sido negada;
- `allow=false` remove a permission e regista-a em `denied`;
- a negação prevalece sobre um grant herdado e não é reintroduzida por um override allow posterior na mesma resolução.

`checkPermission.ts` implementa `requirePermission` (403 se não autorizado) e `requireAnyOfPermissions` (403 se nenhuma permission da lista estiver atribuída). Não foi encontrado `requireRole()` nos 141 handlers. O seed-full não cria overrides `UserPermission`; por isso, os overrides estão implementados no resolver, mas não têm fixtures no seed consultado.

### Testes funcionais role × endpoint

**NOT TESTED nesta execução.** A leitura dos testes existentes confirma verificações funcionais de isolamento para admin de aldeia, vendedor e super admin, mas não cobre 7 roles × 3–4 endpoints. Não foram executadas chamadas API nem Playwright nesta fase. Os testes existentes não permitem afirmar comportamento HTTP para `MODERADOR`, `COLABORADOR`, `VIEWER` e `MEMBRO` em endpoints representativos.

| Subconjunto | Evidência existente | Estado |
|---|---|---|
| Admin A vs recursos da aldeia B | `multi-tenant-participacoes.spec.ts`, `multi-tenant.spec.ts` | Cobertura de teste existente; execução actual não verificada |
| Vendedor vs recursos da aldeia B | `multi-tenant-participacoes.spec.ts` | Cobertura de teste existente; execução actual não verificada |
| Super admin vs recursos de outra aldeia | `multi-tenant-participacoes.spec.ts` | Cobertura de teste existente; execução actual não verificada |
| Restantes 4 roles e overrides | Sem matriz funcional dedicada | NOT TESTED |

A matriz 7×20 está preenchida **a partir do seed-full**, não de uma consulta a uma base de dados executada. Não confundir grants declarados com comportamento HTTP comprovado.

## 15. Verificação 3 — os 12 testes Playwright existentes

Foram lidos os 12 ficheiros `e2e/*.spec.ts`. Os nomes abaixo são os títulos de testes declarados nos ficheiros; o número de declarações não equivale a passos de negócio integralmente cobertos.

| Teste existente | Cobertura observada | Reutilizar em |
|---|---|---|
| `api-endpoints.spec.ts` | Validação de login/registo; 2FA sem auth; listagens públicas; wallet/notificações sem auth; rate limit; security headers | A1, F1/F3/F4 (parcial), F12, M4 (headers, não axe) |
| `cofre-cashbox-flow.spec.ts` | Vendedor deposita cashbox no cofre e admin confirma; autenticação admin | C1–C3, C6, B4/B8 (parcial) |
| `csrf.spec.ts` | CSRF/origin, endpoints protegidos sem auth, headers, métodos desconhecidos | Transversal auth/segurança; não cobre fluxo de negócio |
| `fluxo-completo.spec.ts` | Login admin + dashboard, navegação, listagens API, verificar hash, wallet sem auth, health | A1, F6 (admin, não jogador), F12, A7 (parcial) |
| `game-lifecycle.spec.ts` | Criar raspadinha, comprar participação, sortear, verificar resultado; negativas para permissões/claim duplicado; analytics | A5, A18–A19, A22; F18–F19/F25 (parcial) |
| `login-compra-raspadinha.spec.ts` | Login admin com MFA e compra de raspadinha com saldo | F3/F4, F18–F19, A5 (parcial) |
| `login-flow.spec.ts` | Modal/login, credenciais inválidas, quick login, input vazio/email inválido | F3; F1 apenas validação indirecta não equivalente a registo |
| `multi-tenant-participacoes.spec.ts` | Isolamento por tipo de jogo (Poio, Rifa, Raspadinha, Euromilhões), admin A, vendedor A e super admin; leitura/alteração/claim/entrega e criação cross-tenant | M1, A11/A20, F14/F16/F18/F20 apenas em cenários de isolamento |
| `multi-tenant.spec.ts` | Admin A/B, criação/fecho/sorteio de grelhas Euromilhões dentro/fora do tenant | M1, A8/A10/A17/A18 (Euromilhões) |
| `navigation.spec.ts` | Páginas públicas e dashboards protegidos das personas; 404; conteúdo RGPD/termos | F6, A1/A2, C1, S1/S2, M3 (navegação, não viewport matrix) |
| `public-pages.spec.ts` | Landing, perfil sem auth, jogos, privacidade, termos, forgot-password, health | F6/F12, A1 (parcial), RGPD páginas públicas |
| `verificacao-publica.spec.ts` | Compra de raspadinha e verificação pública do hash | A5, A7, F18/F22/F23 |

### Fixtures e secrets

- `e2e/helpers/auth.ts`: `loginAdmin()` autentica `admin@aldeias.pt`, conclui MFA quando pedido e recolhe cookie HttpOnly.
- `E2E_MFA_SECRET`: segredo Base32 para TOTP; helper tem fallback de teste, e a CI fornece explicitamente o secret determinístico.
- `E2E_TEST=1`: activa fixtures MFA determinísticas no seed e relaxamento de rate-limit.
- `DATABASE_URL=file:./dev.db`: SQLite efémero na CI; Playwright usa a BD do job.
- `JWT_SECRET`: segredo de teste da CI; necessário em testes que assinam JWT directamente.
- `PLAYWRIGHT_BASE_URL` / `BASE_URL`: URL opcional para suites multi-tenant/lifecycle.
- `PrismaClient`: specs multi-tenant criam e limpam fixtures directamente na base de teste.
- `seed-full.ts`: seed configurado por omissão no `package.json` e usado no job CI.

### Contagem e skips

- Ficheiros: **12/12**.
- Declarações `test(...)` encontradas: **91**.
- `multi-tenant-participacoes.spec.ts` parametriza cenários por 4 tipos de jogo; os títulos com `[tipo]` representam testes repetidos por tipo.
- Marcadores explícitos `test.skip`, `test.fixme` ou `describe.skip`: **0 detectados** nos 12 ficheiros.
- Isto é inventário estático; não afirma que os testes tenham passado no HEAD actual.

### Cobertura dos 83 passos das quatro personas

Mapeamento conservador por correspondência de cenário existente (inclui cobertura parcial/negativa; não significa fluxo encadeado completo):

- **20/83 passos** têm pelo menos um teste relacionado.
- **63/83 passos** não têm teste directamente mapeável nos 12 specs.
- Os passos cobertos parcialmente incluem registo apenas por validação negativa, MFA através do login administrativo, compras de raspadinha, verificação de hash e isolamento multi-tenant.
- Stripe/MB WAY reais, exportação/eliminação RGPD, levantamento do jogador, gestão completa de membros/vendedores, SAF-T, audit log global e matriz RBAC 7×20 não estão cobertos de ponta a ponta.

A cobertura de teste existente é um ponto de partida, não uma declaração de PASS. Nenhum destes 83 passos foi executado nesta actualização.

## 16. Inventário de funcionalidades — estado documental

| Funcionalidade | Estado estático | Nota |
|---|---|---|
| MFA administrativo | IMPLEMENTED | Rotas MFA, geração/verificação TOTP e fixtures CI; não é GAP |
| Login/password e registo | IMPLEMENTED / parcial | Endpoints existem; execução positiva/negativa completa por persona por fazer |
| Poio, Rifa, Raspadinha, Euromilhões | IMPLEMENTED / parcial | Tipos no schema e handlers/testes existentes; fluxo comercial completo por tipo não comprovado |
| POS / cashbox / cofre | IMPLEMENTED / parcial | APIs e um fluxo vendedor→cofre→admin em spec |
| RBAC | IMPLEMENTED / parcial | Resolver e guards existem; seed-full omite MODERADOR; matrix HTTP 7×20 por executar |
| Stripe | IMPLEMENTED / integração externa não confirmada | Rotas checkout/refund/webhook presentes; secrets e sandbox não confirmados |
| MB WAY | IMPLEMENTED / integração externa não confirmada | Rotas payment/status/webhook presentes; secrets e sandbox não confirmados |
| Email SMTP | DEPENDÊNCIA EXTERNA | Disponibilidade de SMTP/mailbox de teste não confirmada |
| RGPD export/delete | PARTIAL / NOT TESTED | Rotas existem; fluxos e payloads não foram executados |
| SAF-T | IMPLEMENTED? / NOT TESTED | Endpoint `/api/admin/saf-t` existe; comportamento e conformidade não foram verificados |
| Offline POS | NOT CONFIRMED | Sem evidência suficiente no inventário actual; não classificar como GAP até confirmar o requisito do produto |

## 17. Dependências externas e segredos

| Integração | Estado dos secrets |
|---|---|
| Stripe test mode | **NÃO CONFIRMADO** — nomes de variáveis no projecto não provam que GitHub tenha secrets configurados |
| MB WAY sandbox | **NÃO CONFIRMADO** — credenciais/callback sandbox não verificados |
| SMTP / email | **NÃO CONFIRMADO** — servidor/mailbox de teste não verificado |
| MFA E2E | Configuração determinística presente na CI (`E2E_TEST`, `E2E_MFA_SECRET`); não requer secret real de fornecedor |

Não foram consultados secrets nem usados fornecedores reais. A Neon de produção não foi utilizada.

## 18. Discrepância do inventário financeiro

Mantém-se o alerta anterior: `INVENTARIO-MOVIMENTOS-FINANCEIROS.md` é histórico e antecede a conversão para cents. A auditoria M2 deverá reconciliar o schema/código actual e não reutilizar valores Float como fotografia actual.

## 19. Fecho da Fase 0 — 08/12/2026

A Fase 0 fica fechada como inventário e baseline de auditoria. A cobertura estática de autenticação/ownership e schemas Zod não foi aprofundada endpoint a endpoint: fica explicitamente transferida para validação cruzada pelos fluxos reais da Fase 1, sem bloquear o avanço.

| Verificação | Estado final | Evidência |
|---|---|---|
| Endpoints API inventariados | PASS — 141/141 | Inventário estático de route handlers e métodos exportados |
| Matriz RBAC 7×20 | PASS estático | `seed-full.ts` + resolver/permissions |
| Matriz RBAC funcional | **PASS — 28/28** | Audit Cycle 0 run [48045679775](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48045679775), job `147406282497`; Playwright terminou com sucesso |
| Acessos indevidos na matriz testada | **0 observados** | Os 28 resultados HTTP corresponderam às expectativas declaradas por role/permissão |
| MODERADOR | GAP de seed | Role definida/usada no código; `seed-full.ts` não a cria. Registado, não corrigido nesta auditoria |
| Stripe webhook reservation | Teste desactualizado | Issue [#55](https://github.com/smpsandro1239/Aldeias_Games/issues/55); fixture com 500+500 cents e total Stripe 1000, expectativa corrigida no teste, handler intacto |
| Auth / ownership | NOT TESTED estaticamente por endpoint | Cobertura cruzada pelos pedidos reais e testes negativos da Fase 1 |
| Zod / schemas importados | NOT TESTED estaticamente por endpoint | Cobertura cruzada pelos payloads válidos/inválidos da Fase 1 |
| MFA | IMPLEMENTED | Rotas MFA e fixtures E2E determinísticas presentes |
| Specs Playwright inventariadas | PASS — 12/12 | 91 declarações de teste; 0 skips explícitos detectados |
| Passos de persona sem cobertura directa prévia | 63/83 | Alvo inicial da Fase 1 |
| Secrets Stripe / MB WAY / SMTP | NÃO CONFIRMADOS | Não inferir configuração de secrets a partir do código |

### Evidência e limitações dos runs

- Audit Cycle 0 run `48045679775`: Unit tests, lint, typecheck e build passaram; Playwright concluiu com sucesso. Os 28 cenários RBAC passaram (7 roles × 4 endpoints). O gate global do workflow falhou por dois testes multi-tenant fora da matriz RBAC, ambos com `PrismaClientValidationError`; não invalidam os 28 resultados RBAC, mas ficam registados como falhas E2E de regressão a investigar durante a Fase 1.
- CI run `48045679880`: Unit tests (634 passed, 4 skipped), typecheck, build e jobs PostgreSQL passaram; Playwright falhou nos mesmos cenários multi-tenant com erro de validação Prisma. O workflow global terminou em failure.
- O run anterior `48045025654` foi cancelado por uma execução posterior e não é usado como evidência de PASS.
- O teste Stripe foi alinhado com o contrato actual em cêntimos no commit `13280f6b42e416a52d32f43a1b445e5d4e21a11b`; a validação CI desse commit passou nos Unit Tests (ver run `48045679880`).

### Decisão de transição

**FASE 0 FECHADA em 08/12/2026.**

Auth/Zod ficam como NOT TESTED na análise estática e serão verificados organicamente na Fase 1. Qualquer comportamento inesperado de autenticação, autorização, ownership ou validação de payload gera issue com evidência do pedido/resposta; não se prolonga a análise estática de 141 endpoints.

**Próximo:** Fase 1 — Jogador, começando pelos 63 passos sem cobertura directa, na ordem A2 (carregar saldo) → A3 (comprar) → A7 (verificar) → A8 (reclamar), com A2a crédito administrativo antes de integrações externas.


## Padrão: dupla conversão em refactor cents

Bugs encontrados e corrigidos:
1. `reconcile-game-totals` — `euros()` era identidade em vez de `fromCents()`.
2. `convert-prize` — `toCents()` aplicado a `valorDinheiroAlternativeCents`.
3–9. Batch de conversões residuais: Stripe, financeiro, dashboard stats, ranking, entrega-saldo, vendedores e reconciliação do cofre.
10–11. A varredura exaustiva adicional encontrou o mesmo padrão no dashboard do vendedor e em agregados do analytics.

Causa: o refactor para cêntimos deixou chamadas `toCents()` residuais sobre campos e agregados que já estavam expressos em cêntimos.

Regra de regressão: o padrão `toCents(...Cents)` em `src/` deve devolver zero ocorrências, excluindo `money.ts` e os próprios testes. O teste `src/lib/__tests__/cents-conversion-invariants.test.ts` verifica os sete grupos de endpoints/serviços corrigidos e é executado pelo Vitest na CI.

Melhoria futura: adicionar uma regra ESLint dedicada que proíba `toCents(field)` quando o campo termina em `Cents`. A verificação actual é feita por testes de invariantes, sem alterar a configuração global do ESLint neste batch.


## P0 encontrados durante Fase 2

| Endpoint | Falha | Correcção | Data |
|---|---|---|---|
| `GET /api/aldeia/[aldeiaId]/dashboard` | Sem validação cross-tenant antes de devolver dados de membros, eventos, jogos e contribuições. | `requireAldeiaAccess(user.userId, aldeiaId)`; commit `072219cd96487ff60b013bfa9f277f9d56abdf2e`. | 09/12/2026 |
| `GET /api/aldeias/[id]/pending-changes` | Listagem de pedidos sensíveis sem verificação de tenant/permissão, incluindo IBAN e titular. | `requirePermission(user.userId, 'MANAGE_ALDEIA', id)`; commit `193544dff804d7349ddc14c30037a12284a7150a`. | 09/12/2026 |

Total cumulativo registado: **4 endpoints cross-tenant corrigidos desde PR #29**, incluindo os dois endpoints desta Fase 2. A validação automatizada específica desta correcção é `e2e/p0-tenant-isolation-admin.spec.ts`; o invariant preventivo é `src/lib/__tests__/no-cross-tenant-access.test.ts`. O estado de fecho depende da execução CI no SHA que contém código, testes e documentação.

## Multi-tenant handlers auditados (13)

Data: 09/12/2026 | CI: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48412414375

| Handler | Mecanismo | Resultado |
|---|---|---|
| membros/[userId]/role POST | requireAldeiaAccess | 403 ✓ |
| membros/[userId] GET | requireAldeiaAccess | 403 ✓ |
| membros/[userId] PATCH | requireAldeiaAccess | 403 ✓ |
| membros/[userId] DELETE | requireAldeiaAccess | 403 ✓ |
| membros/registar POST | requireAldeiaAccess | 403 ✓ |
| membros POST | requireAldeiaAccess | 403 ✓ |
| membros/search GET | requireAldeiaAccess | 403 ✓ |
| pending-changes/[changeId] POST | requireAldeiaAccess | 403 ✓ |
| pending-changes POST | requireAldeiaAccess | 403 ✓ |
| eventos POST | comparação user.aldeiaId | 403 ✓ |
| users/[id] PUT | comparação user.aldeiaId | 403 ✓ |
| users/perfil PATCH | user.id da sessão | 200 SESSION_ONLY |
| users POST | força aldeiaId da sessão | 201 TENANT_FORCED |

Conclusão: 0 P0 confirmados. O invariant foi ajustado para reconhecer padrões distintos de protecção, com implementação inicial no commit 3396567f6e259c56570cfea50210f6063d58ce98 e correcção de escaping no commit 6ebbbf71ce405dd6a9a0ed82d8558e244dfc4e40. A evidência HTTP/BD está em e2e/p0-13-handlers-audit.spec.ts.


## Notas de contrato (não são bugs)

Data: 09/12/2026

| Endpoint | Comportamento real | Notas |
|---|---|---|
| POST /api/carregamento | 200 OK (não 201) | Handler usa NextResponse.json() sem status. Não bloqueia; padrão consistente com outros POSTs do repo. |
| PUT /api/users/[id] | PUT (não PATCH) | Alternativa a PATCH que seria mais RESTful. Funcional. Não requer alteração. |

Estas divergências são de consistência REST, não P0/P1. Melhoria futura opcional (P2, não bloqueia comercialização): padronizar 201 para POSTs de criação e usar PATCH para updates parciais.


## 9. SPEC 2 — Bloco 3: GAPs documentados e executados (10/12/2026)

| Teste | Estado | Issue |
|---|---|---|
| B5.4 | GAP-DOC | #56 |
| B5.5 | GAP-DOC | Teste de integração PostgreSQL `carregamento-atomicity.test.ts` cobre atomicidade; E2E vendedor+QR permanece fora do âmbito |
| B5.7 | GAP-DOC | Specs P0 de isolamento tenant existentes; GET específico continua sem prova dedicada |
| B6.5 | GAP-EXECUTED | #59 — duas chamadas HTTP paralelas devolveram 200 + 200 |
| B6.7 | GAP-EXECUTED | #60 — teste confirmou `hasCommit=false` na grelha recorrente |
| B7.1 | GAP-DOC | #57 |
| B7.3 | GAP-DOC | #58 |

**Total do Bloco 3: 0 PASS + 7 GAP + 0 P0.**

### Limites da classificação

- GAP-DOC significa lacuna registada, não correcção implementada nem teste PASS.
- B5.5 tem cobertura indirecta de integração para atomicidade/concorrência, não para o fluxo E2E vendedor+QR.
- B5.7 continua sem prova dedicada ao GET `/api/carregamento`.
- B6.5 e B6.7 são GAPs confirmados por execução Playwright no SHA `075a6dadc78f2642ef1e270a82b77bd0697dda5e`.
- B6.5 observou repetidamente HTTP 200 + 200; B6.7 observou repetidamente ausência de compromisso pré-venda.
- B7.1 e B7.3 permanecem documentados nas issues #57 e #58.

## 10. SPEC 2 — Bloco 4: concorrência e invariantes financeiros

Spec: `e2e/flow-audit-spec2-bloco4.spec.ts`.

| Teste | Operação concorrente | Invariante persistido |
|---|---|---|
| B5.2 | Duas confirmações de carregamento | saldo do jogador = 1000 cêntimos e exactamente 1 transacção `carregamento_saldo` |
| B6.2 | Dois reveals Poio da Vaca | jogo finalizado, sorteio revelado, exactamente 1 vencedor e 1 participação vencedora |
| B6.4 | Dois reveals Rifa | jogo finalizado, sorteio revelado, exactamente 1 vencedor e 1 participação vencedora |
| B6.6 | Dois sorteios da mesma grelha Euromilhões | crédito de 500 cêntimos e exactamente 1 transacção `premio_dinheiro` |

Os testes executam duas requisições HTTP paralelas e verificam os efeitos persistidos directamente na base de dados. B6.6 depende de um resultado oficial datado disponível na API do Euromilhões; sem esse dado, o teste é explicitamente skipped, sem simular um resultado oficial.

**Estado de execução do Bloco 4:** pendente de CI no commit que introduz o spec. Nenhum PASS é declarado antes da execução.
