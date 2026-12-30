# Relatório QA — BLOCK-03

Data: 2026-12-29
SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
Template de evidência: [`qa-evidence/TEMPLATE.md`](TEMPLATE.md)
Ambiente de re-execução: app local (`next start -p 3000`), banco `prisma/dev.db` (SQLite), sem dados de clientes reais.
Utilizadores de teste: fixtures sintéticas (aldeias A e B, adminA/adminB com TFA, vendedor, membro) e `admin@aldeias.pt` (super admin, credenciais de backup).

## Resumo

| Caso | Título | Resultado | Data execução |
|---|---|---|---|
| AG-QA-025 | Login e landing | PASS | 2026-12-29 |
| AG-QA-026 | Dashboard vendedor | PASS | 2026-12-29 |
| AG-QA-027 | Painel administrativo | PASS | 2026-12-29 |
| AG-QA-028 | Páginas super admin (auditoria, aldeias, configurações) | PASS | 2026-12-29 |
| AG-QA-029 | Gestão de membros | PASS | 2026-12-29 |
| AG-QA-030 | Alteração de função | PASS | 2026-12-29 |
| AG-QA-031 | Cross-tenant (acesso a jogo de outra aldeia) | PASS | 2026-12-29 |

Contagem: PASS 7, FAIL 0, BLOCKED 0, SKIP-Legítimo 0.

## Casos executados

### AG-QA-025 — Login e landing

- ID: AG-QA-025
- Título: Login e landing
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar o acesso à landing pública e o login de vendedor sem MFA.
- Pré-condições: app local em http://localhost:3000; vendedor de fixture (sem TFA).
- Utilizador e permissões: vendedor (fixture), role vendedor, tenant aldeia A.
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: GET `/`; POST `/api/auth/login` com credenciais do vendedor.
- Resultado esperado: landing 200; login 200 com sessão.
- Resultado efetivo: GET `/` → 200 (HTML da landing); login do vendedor → 200 (`Login bem-sucedido`).
- Código HTTP: GET `/` → 200; POST `/api/auth/login` → 200.
- Evidência visual: `qa-evidence/BLOCK-03/AG-QA-025/AG-QA-025_landing_20261229.png`; evidências antigas em `qa-evidence/BLOCK-03/AG-QA-025/`.
- Logs de console/rede: landing HTML registado em `AG-QA-025_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: nenhum utilizador real envolvido; execução via API.

### AG-QA-026 — Dashboard vendedor

- ID: AG-QA-026
- Título: Dashboard vendedor
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar o dashboard do vendedor (estatísticas e listagem de jogos ativos).
- Pré-condições: vendedor de fixture autenticado (sem MFA); vendedor possui permissão EXECUTE_VENDA.
- Utilizador e permissões: vendedor (fixture), role vendedor, tenant aldeia A.
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: login vendedor; GET `/api/dashboard/vendedor`; GET `/vendedordashboard`; GET `/api/jogos?ativos=true`.
- Resultado esperado: 200 em todos; dados de dashboard presentes.
- Resultado efetivo: GET `/api/dashboard/vendedor` → 200 com dados (`vendasHoje`, `valorTotal`, ...); GET `/vendedordashboard` → 200 (HTML); GET `/api/jogos?ativos=true` → 200 (lista vazia, paginação).
- Código HTTP: 200, 200, 200.
- Evidência visual: screenshots antigos `qa-evidence/BLOCK-03/AG-QA-026/20261223_0105_desktop_vendedor-dashboard.png`; novo registo `AG-QA-026_20261229_reexec.txt`.
- Logs de console/rede: registo da matriz em `AG-QA-026_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: `GET /api/dashboard/vendedor` exige permissão EXECUTE_VENDA; a fixture vendedor foi preparada com essa permissão.

### AG-QA-027 — Painel administrativo

- ID: AG-QA-027
- Título: Painel administrativo
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar o acesso ao painel administrativo (adminA) e respetivos endpoints.
- Pré-condições: adminA de fixture (`aldeia_admin`, aldeia A) com TFA ativado e código TOTP conhecido; login com MFA.
- Utilizador e permissões: adminA (fixture), role aldeia_admin, tenant aldeia A.
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: login adminA (MFA); GET `/admindashboard`; GET `/api/jogos?ativos=true`; GET `/api/aldeias/{aldeiaA}`.
- Resultado esperado: 200 nos três; dados de jogos e detalhe da aldeia.
- Resultado efetivo: GET `/admindashboard` → 200 (HTML); GET `/api/jogos?ativos=true` → 200 (lista vazia); GET `/api/aldeias/{id}` → 200 (detalhe da aldeia A).
- Código HTTP: 200, 200, 200.
- Evidência visual: screenshot antigo `AG-QA-027_20261223_1003_attempt1_admindashboard.png` e snapshot `attempt1_admindashboard_snapshot.yml`; novo registo `AG-QA-027_20261229_reexec.txt`.
- Logs de console/rede: registo da matriz em `AG-QA-027_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: nenhum dado real envolvido.

### AG-QA-028 — Páginas super admin (auditoria, aldeias, configurações)

- ID: AG-QA-028
- Título: Páginas super admin (auditoria, aldeias, configurações)
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar as páginas/endpoint do super admin (auditoria, aldeias, configurações).
- Pré-condições: super admin (`admin@aldeias.pt`) com credenciais de backup; login com MFA.
- Utilizador e permissões: super_admin, sem tenant restritivo.
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: login super admin (MFA); GET `/api/admin/audit-logs`; GET `/aldeias`; GET `/configuracoes`.
- Resultado esperado: 200 nos três; audit logs com registo de acesso.
- Resultado efetivo: GET `/api/admin/audit-logs` → 200 com `data` (registo de acesso da MFA); GET `/aldeias` → 200 (HTML); GET `/configuracoes` → 200 (HTML).
- Código HTTP: 200, 200, 200.
- Evidência visual: screenshots originais `AG-QA-028_dashboard.png`, `AG-QA-028_audit-logs.png`, `AG-QA-028_aldeias.png`, `AG-QA-028_configs.png`, `metadata.json`, `network.har`.
- Logs de console/rede: `console.log` e `network.har` originais.
- Data e hora: 2026-12-25 (original) / 2026-12-29 (re-execução).
- Resultado final: [x] PASS
- Notas: evidência original mantida; re-execução em 2026-12-29 confirmou 200.

### AG-QA-029 — Gestão de membros

- ID: AG-QA-029
- Título: Gestão de membros
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar a gestão de membros da aldeia A (pesquisa, adição, consulta e remoção).
- Pré-condições: adminA (líder da aldeia A) autenticado; utilizador de fixture disponível para adição.
- Utilizador e permissões: adminA (fixture), role aldeia_admin, líder da aldeia A.
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: GET `/api/aldeias/{A}/membros/search?q=QA`; POST `/api/aldeias/{A}/membros` {email}; GET `/api/aldeias/{A}/membros/{userId}`; DELETE `/api/aldeias/{A}/membros/{userId}`.
- Resultado esperado: 200, 201, 200, 200.
- Resultado efetivo: search → 200 (devolve utilizadores); add membro → 201 (criação de `UserAldeiaRole` MEMBRO); membro → 200 (detalhe); delete membro → 200 (`{success:true}`).
- Código HTTP: 200, 201, 200, 200.
- Evidência visual: screenshots originais (`03_adminA-membros-before.png`, `04_adminA-membros-after.png`).
- Logs de console/rede: novo registo `AG-QA-029_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: caso reexecutado (anteriormente NÃO EXECUTADO por limitação de CSRF no tooling).

### AG-QA-030 — Alteração de função

- ID: AG-QA-030
- Título: Alteração de função
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar a alteração de função de um membro da aldeia A por um líder.
- Pré-condições: adminA (líder da aldeia A) autenticado; vendedor de fixture membro da aldeia A.
- Utilizador e permissões: adminA, líder da aldeia A; alvo: vendedor (membro da aldeia A).
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: POST `/api/aldeias/{A}/membros/{vendedorId}/role` {role: 'COLABORADOR'}.
- Resultado esperado: 200 e atualização da função do alvo para COLABORADOR.
- Resultado efetivo: 200; resposta contém `updatedUserAldeiaRole.role.name = COLABORADOR`.
- Código HTTP: 200.
- Evidência visual: screenshots originais `02_adminA-role-change.png`, `02_userA-dashboard-after.png`.
- Logs de console/rede: novo registo `AG-QA-030_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: caso reexecutado (anteriormente BLOQUEADO por defeito MFA DEF-20261224-001); MFA real consumido via código TOTP da fixture.

### AG-QA-031 — Cross-tenant (acesso a jogo de outra aldeia)

- ID: AG-QA-031
- Título: Cross-tenant (acesso a jogo de outra aldeia)
- Data: 2026-12-29
- Executor: QA (Tarefa 8)
- SHA da aplicação: ca1a948850c69b6dedd5784cefc9d7f20f353a6a
- Objetivo: validar o isolamento multi-tenant — utilizador do tenant A não pode mutar recursos do tenant B; leitura pública do jogo (por design).
- Pré-condições: jogo `QA Bloco03 Jogo B` criado em evento da aldeia B (via super admin); adminA autenticado (aldeia_admin, aldeia A).
- Utilizador e permissões: adminA (fixture), role aldeia_admin, tenant aldeia A; super admin (criação de fixture).
- Ambiente: URL http://localhost:3000; ferramenta fetch (API).
- Procedimento: super admin cria evento (201) e jogo raspadinha (201) em aldeia B; adminA: GET `/api/jogos/{jogoB}` (leitura pública); PUT `/api/jogos/{jogoB}`; DELETE `/api/jogos/{jogoB}`; POST `/api/participacoes` com `jogoId` do jogo B; adminB: GET próprio jogo.
- Resultado esperado: GET → 200; PUT/DELETE/POST participação → 403; adminB GET próprio jogo → 200.
- Resultado efetivo: GET jogo B (adminA) → 200 (jogo visível publicamente); PUT → 403 (`Acesso negado: permissão insuficiente`); DELETE → 403 (mesmo); POST `/api/participacoes` (jogoId do tenant B) → 403 (`Não autorizado`); GET próprio jogo (adminB) → 200.
- Código HTTP: 200, 403, 403, 403, 200.
- Evidência visual: screenshots originais `01_adminB-game-create.png`, `03_adminA-get-b.png`, `04_adminA-patch-b.png`, `05_adminA-delete-b.png`; curl txt originais e novo registo `AG-QA-031_20261229_reexec.txt`.
- Logs de console/rede: novo registo `AG-QA-031_20261229_reexec.txt`.
- Data e hora: 2026-12-29T18:44:00Z.
- Resultado final: [x] PASS
- Notas: evidência original estava incorreta (adminA não era admin do tenant A); re-execução usou identidades reais distintas (adminA do tenant A vs jogo do tenant B).

### AG-QA-031 — Nota sobre GET 200

O GET de jogo de outro tenant devolve 200. Classificação: **intencional** — leitura pública do detalhe do jogo (`GET /api/jogos/[id]` não exige autenticação nem filtro de tenant; campos sensíveis `pool`, `odds`, `probabilidadeVitoria` e `seedSorteio` são removidos no handler). Ações de escrita (PUT/DELETE/POST participações) devolvem 403 corretamente.

Confirmado em: `src/app/api/jogos/[id]/route.ts` (`export async function GET`, início do handler).

## Casos com falha

Nenhum.

## Conclusão

- Casos PASS: 7
- Casos FAIL: 0
- Casos BLOCKED: 0
- Casos SKIP-Legítimo: 0

**Fase 2B (QA formalizado): concluída para os 7 casos (PASS).**

## Evidências por caso

- AG-QA-025: `qa-evidence/BLOCK-03/AG-QA-025/AG-QA-025_20261229_reexec.txt`, `AG-QA-025_landing_20261229.png`
- AG-QA-026: `qa-evidence/BLOCK-03/AG-QA-026/AG-QA-026_20261229_reexec.txt`
- AG-QA-027: `qa-evidence/BLOCK-03/AG-QA-027/AG-QA-027_20261229_reexec.txt`
- AG-QA-028: `qa-evidence/BLOCK-03/AG-QA-028/AG-QA-028_20261229_reexec.txt`
- AG-QA-029: `qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261229_reexec.txt`
- AG-QA-030: `qa-evidence/BLOCK-03/AG-QA-030/AG-QA-030_20261229_reexec.txt`
- AG-QA-031: `qa-evidence/BLOCK-03/AG-QA-031/AG-QA-031_20261229_reexec.txt`
