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
