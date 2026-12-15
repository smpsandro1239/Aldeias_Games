# Transição Fase 3 → Fase 4 — Aldeias Games

Data de consolidação: 11/12/2026  
Branch: `main`  
HEAD consultado antes desta consolidação: `d49b4b18f5b72f00d2130cae6f22393711c9ba83`

## 1. Decisão formal da Fase 3

**🟡 FASE 3 FECHADA COM GAPS E RISCOS DOCUMENTADOS**

Baseline congelado:
- FAILs funcionais comprovados em aberto: **0**.
- GAPs: **V5 e V10**.
- RISCOS: **V10**.
- V11: **IMPLEMENTADO (evidência estática)**; não promover nesta consolidação.
- Não reabrir V1–V12 sem evidência nova.
- Não executar novamente testes da Fase 3 nem alterar código.

### Matriz final V1–V12

| Item | Estado | SHA | Workflow | Evidência |
|---|---|---|---|---|
| V1 — Login vendedor | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: sessão autenticada e acesso POS aprovados; teste em `e2e/flow-audit-fase3-vendedor.spec.ts`. |
| V2 — Dashboard POS | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: dashboard apresenta jogos, pedidos pendentes e caixa persistida. |
| V3 — Confirmar carregamento | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: crédito da carteira e caixa uma única vez. |
| V4 — Venda de participação | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: participação, stock, evento, caixa e replay idempotente persistidos. |
| V5 — Comissão POS | GAP funcional documentado | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Teste identificado como `GAP-CONFIRMADO`: a venda POS não cria comissão automática. Não existe evidência formal de requisito obrigatório de comissão fixa. |
| V6 — Fecho de caixa | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: débito da caixa do vendedor, crédito do cofre e reconciliação. |
| V7 — Entrega ao administrador | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: pedido, transição, transferência, movimentos e auditoria persistidos. |
| V8 — Histórico | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: origem, ordenação e ownership dos registos do vendedor autenticado. |
| V9 — Comissão administrativa | PASS runtime (A/B/C, decisão congelada) | `d49b4b18f5b72f00d2130cae6f22393711c9ba83` | CI #2564 / run `48731555517`; job PostgreSQL `149801848079` | PostgreSQL 16: A devolveu 409 sem mutações; B devolveu HTTP 200 e persistiu 1000 cêntimos, uma transação e acumulado 1125 cêntimos; C repetiu a chamada com `alreadyProcessed=true`, mesmo ID, uma transação e acumulado estável. **Ressalva de execução:** a asserção de B falhou porque esperava `100` em `body.comissao`, enquanto a resposta observada foi `10`; o job PostgreSQL terminou FAILURE. A classificação funcional V9 permanece a decisão congelada, mas o run #2564 não é CI totalmente verde. |
| V10 — Offline | GAP + RISCOS documentados | `d49b4b18f5b72f00d2130cae6f22393711c9ba83` | Sem workflow runtime específico para o retry periódico | Código/funções existentes em `src/features/vendedor/use-offline-sales.ts`; testes unitários de fila offline existentes. O retry periódico permanece GAP; persistência local e dados pessoais na fila permanecem RISCOS. |
| V11 — Isolamento da caixa | IMPLEMENTADO (evidência estática) | `d49b4b18f5b72f00d2130cae6f22393711c9ba83` | Não promovido a PASS no baseline congelado | Handler `src/app/api/vendedor/cashbox/route.ts` limita a leitura a `user.id`; existe teste E2E no ficheiro de auditoria, mas a classificação formal mantida nesta transição é a do baseline: análise estática. |
| V12 — Venda cruzada proibida | PASS runtime | `513f00024a5ac1ebb460781172486d06082d3416` | CI #2559 / run `48645791168` | Playwright: vendedor A recebeu 403 ao tentar vender jogo da aldeia B e ao falsificar operador; snapshots antes/depois confirmaram ausência de alterações em participações, saldos, caixa, ledger e operações POS. |

### Runs de referência

- CI #2559, SHA `513f00024a5ac1ebb460781172486d06082d3416`: SUCCESS; Playwright **273 passed, 7 skipped, 0 failed**. Contém as provas V1–V8 e V12 usadas na matriz.
- Audit Cycle #1047, run `48645792679`, mesmo SHA: SUCCESS.
- CI #2564, SHA `d49b4b18f5b72f00d2130cae6f22393711c9ba83`: FAILURE no job PostgreSQL devido à asserção de B descrita em V9. Os jobs CI principal, lint, migration validation, wallet cents e Audit Cycle #1052 terminaram com sucesso; isto não torna o workflow CI #2564 globalmente verde.
- Migration & Seed Ledger Validation #960, run `48731555579`: SUCCESS no SHA actual.
- Security Audit #2328, run `48731555510`: SUCCESS no SHA actual; o resultado respeita o gate configurado e não deve ser interpretado como ausência de advisories.

## 2. GAPs

### V5 — Comissão POS
- A venda POS não cria comissão automaticamente.
- A atribuição é realizada posteriormente através do processamento administrativo em `PATCH /api/admin/vendedores`.
- A ausência de comissão fixa não é classificada como GAP: não foi encontrada evidência de que essa modalidade seja requisito formal obrigatório.

### V10 — Retry offline
- Não existe retry periódico automático documentado para a fila offline.
- As vendas falhadas permanecem pendentes para nova tentativa/reconciliação.

## 3. RISCOS

### V10 — Persistência offline
- A fila depende de `localStorage`; uma limpeza global através de `localStorage.clear()` pode eliminar a fila.
- A fila pode conter dados pessoais de clientes (nome, telefone e email) antes da sincronização.
- A indisponibilidade de Web Locks impede a operação segura entre separadores; o comportamento implementado é de falha segura e preservação da fila.

## 4. LIMITAÇÕES

- A prova CI #2559 pertence ao SHA `513f00024a5ac1ebb460781172486d06082d3416`, não ao HEAD actual.
- O CI #2564 no HEAD actual terminou FAILURE no job PostgreSQL por divergência entre a asserção de B e o valor observado. Não declarar esse run totalmente verde.
- V11 permanece na classificação formal congelada de implementação/análise estática.
- Não foi calculada percentagem de cobertura por linhas/branches; os números abaixo são inventário de ficheiros de teste, não métricas de coverage.
- Testes reais de fornecedor Stripe e MB WAY continuam dependentes de credenciais/sandbox; CI com mocks não equivale a validação do fornecedor.
- Operações de produção/Neon, runbooks de migração e reconciliação continuam fora da evidência de CI.
- O endpoint de refund Stripe permanece fail-closed enquanto a compensação financeira não estiver validada.

## 5. Inventário técnico preparatório da Fase 4

### 5.1 Estado do âmbito

**O âmbito funcional da nova auditoria Fase 4 ainda não está formalmente definido.** Por isso, a lista seguinte é um inventário de superfícies técnicas existentes no HEAD `d49b4b18f5b72f00d2130cae6f22393711c9ba83`; não transforma automaticamente estas áreas em requisitos da Fase 4.

Existe no repositório um artefacto legado chamado “Phase 4”:
- `.github/RUN_PHASE4`
- `.github/workflows/apply-phase4-tests.yml`
- `scripts/refactor-money/apply-phase4-tests.py`

Esse workflow/script destina-se a migrar fixtures de testes monetários para campos `*Cents` e pode escrever em `src/__tests__`. **Não foi executado e não é a definição do âmbito da nova auditoria Fase 4.** Não executar nesta transição.

### 5.2 Funcionalidades existentes no inventário

1. POS do vendedor e fila offline.
2. Caixa individual do vendedor, movimentos e histórico.
3. Pedido de entrega de saldo do vendedor e confirmação administrativa.
4. Cofre: depósitos, levantamentos, resumo e reconciliação.
5. Carteira: leitura, carregamentos e ajustes.
6. Comissões: configuração administrativa, cálculo e persistência.
7. Participações, vendas, stock e idempotência POS.
8. Integrações de pagamento Stripe e MB WAY, incluindo webhooks.
9. RBAC, associação a aldeias e isolamento multi-tenant.
10. AuditLog e trilho de movimentos financeiros.

Estas áreas são superfícies disponíveis para delimitação; não são ainda o âmbito aprovado da Fase 4.

### 5.3 Endpoints e handlers identificados

| Endpoint | Métodos observados | Handler |
|---|---|---|
| `/api/vendedor/cashbox` | GET | `src/app/api/vendedor/cashbox/route.ts` |
| `/api/vendedor/entrega-saldo` | POST, GET | `src/app/api/vendedor/entrega-saldo/route.ts` |
| `/api/vendedor/saldo-angariado` | GET | `src/app/api/vendedor/saldo-angariado/route.ts` |
| `/api/admin/vendedores` | GET, PUT, PATCH | `src/app/api/admin/vendedores/route.ts` |
| `/api/admin/vendedores-stats` | GET | `src/app/api/admin/vendedores-stats/route.ts` |
| `/api/admin/entregas-saldo` | GET, PATCH | `src/app/api/admin/entregas-saldo/route.ts` |
| `/api/admin/pedidos-carregamento` | GET | `src/app/api/admin/pedidos-carregamento/route.ts` |
| `/api/admin/pedidos-carregamento/[id]/confirmar` | POST | `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts` |
| `/api/comissoes` | GET, POST | `src/app/api/comissoes/route.ts` |
| `/api/participacoes` | GET, POST | `src/app/api/participacoes/route.ts` → `get-handler.ts`, `post-handler.ts` |
| `/api/pedidos-carregamento` | GET, PATCH | `src/app/api/pedidos-carregamento/route.ts` |
| `/api/cofre/pedido-deposito` | POST, GET | `src/app/api/cofre/pedido-deposito/route.ts` |
| `/api/cofre/confirmar-deposito/[id]` | PUT | `src/app/api/cofre/confirmar-deposito/[id]/route.ts` |
| `/api/cofre/levantamento` | POST, GET | `src/app/api/cofre/levantamento/route.ts` |
| `/api/cofre/reconciliacao` | GET | `src/app/api/cofre/reconciliacao/route.ts` |
| `/api/cofre/resumo` | GET | `src/app/api/cofre/resumo/route.ts` |
| `/api/wallet` | GET | `src/app/api/wallet/route.ts` |
| `/api/wallet/adjust` | POST | `src/app/api/wallet/adjust/route.ts` |
| `/api/wallet/carregar` | POST, GET | `src/app/api/wallet/carregar/route.ts` |
| Stripe / MB WAY | Rotas presentes na árvore; métodos a confirmar na delimitação específica | `src/app/api/stripe/*`, `src/app/api/mbway/*`, `src/app/api/pagamentos/*` |

### 5.4 Entidades Prisma relacionadas

- Identidade e autorização: `User`, `Role`, `Permission`, `UserGlobalRole`, `UserAldeiaRole`, `UserPermission`.
- Ledger e comissões: `Transacao`, `Comissao`, `AuditLog`.
- Carteira e carregamentos: `PedidoCarregamento`.
- Caixa e cofre: `VendedorCashbox`, `VendedorCashboxTransaction`, `Vault`, `VaultTransaction`, `EntregaSaldo`, `PedidoDepositoCofre`.
- POS e vendas: `Participacao`, `Jogo`, `Evento`, `PosOperation`.
- Integrações: `WebhookEvent`.

Fonte de schema: `prisma/schema.prisma`.

### 5.5 Fixtures e helpers já existentes

- Seeds: `prisma/seed-full.ts`, `prisma/seed-ledger.ts`, `prisma/seed-minimal.ts`, `prisma/seed.ts`.
- Autenticação E2E: `e2e/helpers/auth.ts` (`loginAs`, `loginAdmin`).
- Limpeza de fixtures multi-tenant: `e2e/helpers/cleanup-tenant.ts`.
- Bases de teste: `src/__tests__/helpers/test-db.ts`, `src/__tests__/helpers/test-db-postgres.ts`, `src/__tests__/helpers/global-teardown.ts`.
- Fluxo de caixa/cofre existente: `e2e/cofre-cashbox-flow.spec.ts`.
- Fluxo de vendedor existente: `e2e/flow-audit-fase3-vendedor.spec.ts`.

### 5.6 Cobertura existente — inventário de ficheiros

Contagem estática da árvore Git no HEAD consultado:
- 43 páginas `src/app/**/page.tsx`.
- 141 Route Handlers `src/app/api/**/route.ts`.
- 42 workflows em `.github/workflows`.
- 25 ficheiros E2E `e2e/*.spec.ts`.
- 42 ficheiros de testes unitários em `src/__tests__/unit`.
- 54 ficheiros de integração em `src/__tests__/integration`.
- 1 ficheiro de testes de hooks e 10 ficheiros de testes em `src/lib`.

Runs de cobertura funcional já existentes:
- CI #2559: 273 Playwright PASS, 7 SKIP; Vitest 663 PASS, 4 SKIP, no SHA `513f00024a5ac1ebb460781172486d06082d3416`.
- Estes totais não são percentagens de cobertura e não representam execução no HEAD actual.

### 5.7 Riscos conhecidos a considerar na definição de âmbito

- Comissão POS não automática (V5).
- Fila offline em `localStorage`, PII local e ausência de retry periódico (V10).
- Stripe e MB WAY sem validação E2E com credenciais reais de sandbox.
- Reconciliação e migração na Neon de produção dependem dos runbooks e operação controlada; CI não comprova o estado da base de produção.
- O relatório de segurança mantém advisories HIGH; o gate configurado em SUCCESS não significa ausência de vulnerabilidades.
- Refund Stripe permanece bloqueado/fail-closed até existir fluxo de compensação financeira validado.

## 6. Estado da transição

- Fase 3: **decisão de auditoria fechada**, com GAPs e RISCOS documentados.
- Relatório e inventário técnico: consolidados neste documento.
- Fase 4: **inventário técnico preparatório concluído; âmbito funcional ainda por aprovar**.
- Nenhum teste foi criado ou executado para esta consolidação.
- Nenhum código, schema, fixture ou workflow foi alterado.


## Adenda — V5 comissão POS automática (15/12/2026)

A decisão funcional foi clarificada: quando a comissão do operador está activa, deve ser calculada e reconhecida imediatamente com a venda; quando está desactivada ou a percentagem é zero, não é criado movimento de comissão.

Implementação em `src/app/api/participacoes/post-handler.ts`:
- aplica-se à venda POS em dinheiro, dentro da transacção que cria participação e movimento de caixa;
- usa `Comissao.percentual` quando existe configuração específica, caso contrário `User.comissaoPercentual`;
- valida a configuração (0–50%) e o tenant antes de registar;
- incrementa `comissaoTotalCents`, cria `Transacao(comissao, pendente)` e `AuditLog` atomicamente;
- usa `COMISSAO:POS:<Participacao.id>` como referência idempotente; replay da operação POS não repete o crédito;
- comissão desactivada ou 0% não cria movimento; configuração inválida ou cross-tenant aborta a venda.

O movimento pendente reconhece o valor devido ao vendedor; não credita automaticamente a carteira nem liquida a comissão. A validação E2E substitui o antigo teste que esperava zero: fixture activa a 10%, venda de 250 cêntimos, comissão de 25 cêntimos, um movimento pendente e referência à participação.

Estado V5: **implementação concluída; aguarda CI pós-alteração**. Não declarar PASS runtime antes dos workflows deste commit terminarem.
