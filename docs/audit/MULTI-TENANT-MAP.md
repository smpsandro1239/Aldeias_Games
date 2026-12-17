# Mapa de auditoria multi-tenant — participações

Data da revisão: 04/12/2026  
Branch: `main`  
HEAD de código analisado: `f15065dbbf441d73b3dbed1bba20cf67a8ea679c`  
Âmbito: fronteiras HTTP sob `src/app/api/participacoes/`, incluindo handlers partilhados em `_lib/`.

> Este documento substitui a fotografia estática de 03/12/2026. A revisão é de código; os testes de regressão e workflows são identificados separadamente. Não representa uma certificação integral de segurança.

## Resumo executivo

A comparação directa do código actual com a revisão anterior confirma que as três falhas P0 então descritas em GET/PUT/DELETE por ID já receberam correcções de isolamento no código. A rota de verificação por hash também passou a validar o tenant e resolver permissões no contexto da aldeia.

A auditoria não está encerrada. Foram identificadas lacunas adicionais no tratamento do tipo de reclamação de prémio, autorização por capacidade, mutação de estado financeiro, enumeração de hashes e minimização de dados na prova pública.

## Matriz actual

| Endpoint | Controlo observado no HEAD | Estado da auditoria |
|---|---|---|
| `GET /api/participacoes/[id]` | Utilizador comum limitado à própria participação; outros papéis passam por tenant guard e exigem `MANAGE_ALDEIA` ou `EXECUTE_VENDA` no tenant. | Autorização implementada; teste de capacidade pendente CI. Payload ainda inclui campos internos da participação e PII, a minimizar. |
| `PUT /api/participacoes/[id]` | Carrega participação e aldeia; exige `MANAGE_ALDEIA` no tenant; aceita apenas `premioEntregue`, `metodoEntrega`, `observacoes`; actualização condicional + AuditLog na mesma transacção. | Implementado; teste de mutação financeira proibida e entrega concorrente adicionado, CI pendente. |
| `DELETE /api/participacoes/[id]` | Autenticação, tenant guard e `MANAGE_ALDEIA` continuam obrigatórios; eliminação física está bloqueada com 409. | Hard delete bloqueado para preservar Ledger, números vendidos e histórico; teste de preservação adicionado, CI pendente. |
| `POST /api/participacoes/verificar` | Procura hash e valida tenant/permissões antes de devolver dados. Respostas para hash inexistente, cross-tenant ou sem capacidade são indistinguíveis; email não é usado como fallback de telefone. | Mitigação implementada; teste de não-enumeração adicionado, CI pendente. Minimização do payload autorizado ainda por rever. |
| `POST /api/participacoes/[id]/claim-premio` | Valida estritamente `claimType`; operadores ficam limitados à aldeia do evento em todas as modalidades, excepto super-admin; operações de crédito usam transacção e guard de claim. | Fixes de enum e tenant aplicados; testes negativos adicionados, CI pendente. A alternativa de titularidade por email continua em revisão de desenho. |
| `GET /api/participacoes/[id]/prova` | Endpoint público por desenho; anónimo pode consultar com o ID da participação. A resposta calcula e devolve resultado/grid/ganhador sem exigir estado de revelação. | Risco crítico: resultado de raspadinha acessível antes da revelação; rever também PII e contrato público. `RISK-DRAW-004`. |
| `POST /api/participacoes/[id]/revelar` | Exige sessão e ownership; actualização condicional por `id`, `userId` e `revelado=false` impede sucesso duplo concorrente. | Implementação atómica e teste de concorrência adicionados; CI pendente. |
| `POST /api/participacoes` | Valida jogo/tenant e delega nos handlers; a resposta de criação devolve participação completa e acrescenta `grid`/`hasWin`. | Risco crítico: seed, resultado e grid da raspadinha são enviados antes da revelação (`RISK-DRAW-004`). |
| `GET /api/participacoes` | Filtros por papel: super-admin global, admin por jogos da aldeia, vendedor pelas próprias vendas, utilizador pelas próprias participações. | Rever todos os filtros combinados, paginação e dados pessoais; testes dedicados existentes para filtros. |

## Detalhes dos achados actuais

### 1. GET por ID — autorização por capacidade

A rota actual valida a aldeia para papéis diferentes de `user`, mas não exige explicitamente uma capacidade como `MANAGE_ALDEIA` ou `EXECUTE_VENDA`. Como o payload inclui email e telefone, é necessário provar que todos os papéis que passam o tenant guard estão autorizados a ver esses dados.

Risco: `AUDIT-MT-READ-001`.

### 2. PUT por ID — fronteira financeira e atomicidade

O tenant guard é executado antes da mutação. Porém:
- `estadoPagamento` e `revelado` são lidos directamente do body, sem schema específico visível nesta rota;
- `estadoPagamento` não deve ser alterado por um endpoint genérico sem validar o fluxo financeiro e o Ledger;
- o ramo `premioEntregue` chama `requirePermission` sem passar o `aldeiaId` validado;
- `alteracaoParticipacao.create` ocorre antes e fora da transacção da actualização da participação.

Risco: `AUDIT-MT-PUT-001`.

### 3. Claim de prémio — enum estrito obrigatório

A rota declara quatro tipos válidos, mas atribui o valor do body sem validar que pertence ao conjunto. Um valor desconhecido pode não entrar em nenhum ramo nomeado e alcançar o ramo final que credita a carteira. A alternativa de titularidade por email torna este cenário especialmente importante para testar com um vendedor e uma participação de outro tenant.

Risco: `AUDIT-MT-CLAIM-001`.  
Teste de regressão acrescentado em `src/__tests__/integration/real-db/claim-premio-validation.test.ts`; validação CI pendente no momento da revisão.

### 4. Verificação por hash — não-enumeração

A rota impede a devolução dos dados se a aldeia não corresponder, mas responde de forma diferente para uma hash existente noutro tenant e uma hash inexistente. Deve ser avaliado se a API pode devolver uma resposta indistinguível para evitar confirmação da existência do registo.

Risco: `AUDIT-MT-VERIFY-001`. A correcção de não-enumeração está em `82816e6`; teste em `7244cc6`.

### 5. Prova pública — minimização

O endpoint é público por desenho, mas divulga nome do cliente/utilizador, nome do vendedor, valor pago e informação da aldeia/prémio. A necessidade de cada campo tem de ser justificada no contrato de prova pública; não se deve confundir verificabilidade criptográfica com divulgação de identidade.

Risco: `AUDIT-MT-PROOF-001`.

## Handlers partilhados em `_lib/`

| Ficheiro | Responsabilidade | Fronteira de autorização |
|---|---|---|
| `euromilhoes.ts` | Validação de números/grelha e operações por `jogoId`. | Não; depende da rota HTTP. |
| `poio.ts` | Normalização de coordenadas e ocupação dentro do jogo. | Não; depende da rota HTTP. |
| `raspadinha.ts` | Preparação/validação e operações transaccionais. | Não; depende da rota HTTP. |
| `rifa.ts` | Validação de números e unicidade por `jogoId`. | Não; depende da rota HTTP. |
| `index.ts` | Registo e despacho para handlers por tipo. | Não; depende da rota HTTP. |
| `types.ts` | Contratos TypeScript dos handlers. | Não. |

Os handlers internos não substituem a autorização na fronteira HTTP. Cada rota que os invoque tem de validar identidade, permissão, tenant e ownership antes de executar a operação.

## Histórico preservado — revisão de 03/12/2026

A revisão anterior identificou:
- ausência de validação de tenant em GET por ID;
- permissões PUT/DELETE resolvidas sem `aldeiaId`;
- DELETE por ID sem condição de tenant;
- verificação por hash global sem isolamento.

O código actual já contém correcções de tenant para GET/PUT/DELETE e verificação. A evidência de 36/36 testes Playwright (9 cenários × 4 jogos) está registada em `docs/audit/RISCOS.md`. A revisão antiga permanece relevante como histórico de causa e detecção, mas não deve ser usada como descrição do código actual.

## Critérios de encerramento da Fase 1

1. Testes positivos e negativos para admin A/B, vendedor A/B, super-admin e utilizador comum.
2. Cobertura dos quatro jogos e dos métodos GET/POST/PUT/PATCH/DELETE existentes.
3. Testes de claim de prémio para cada tipo, valor desconhecido, emailMatch, concorrência e tenant diferente.
4. Testes de não-enumeração de hashes e minimização da prova pública.
5. Testes que provem que estado de pagamento não pode divergir do Ledger.
6. Verificação de MFA conforme política por papel e operação.
7. CI integral aprovada no mesmo SHA e artefactos preservados.
8. Confirmação de deployment e teste controlado de produção apenas com autorização explícita.

**Estado global:** EM INVESTIGAÇÃO. Nenhum risco acima é considerado RESOLVIDO por esta revisão documental.


### Actualização — hardening adicional de leitura e revelação (04/12/2026)

- GET por ID: exigência de capacidade tenant-aware aplicada; teste positivo/negativo em `participacao-read-permission.test.ts` (`a37246d`, `7b9c5fc`). A resposta ainda expõe campos internos completos e deve ser minimizada.
- Verificação de hash: não enumeração e minimização do campo telefone/email (`82816e6`, `7244cc6`, `3893515`).
- Revelação: operação condicional atómica com teste concorrente e de ownership (`039dae2`, `137283a`).
- Todos os itens permanecem IMPLEMENTADOS até a CI executar os testes no SHA que contém as alterações.


### Actualização de handlers — 04/12/2026

**PUT de participação**
- O contrato foi limitado à entrega/reversão de prémio. Alterações directas de `estadoPagamento` e `revelado` são rejeitadas.
- `MANAGE_ALDEIA` é resolvida com o `aldeiaId` do recurso.
- A mudança de `premioEntregue` é condicional e o registo `AlteracaoParticipacao` é criado na mesma transacção.
- Teste de integração: `participacao-prize-delivery-atomicity.test.ts`.

**GET por ID**
- Para perfis não-utilizador, a leitura de dados pessoais exige `MANAGE_ALDEIA` ou `EXECUTE_VENDA` no tenant.
- Teste positivo/negativo: `participacao-read-permission.test.ts`.

**Revelação**
- A operação é limitada por ownership e usa actualização condicional para impedir dupla conclusão concorrente.
- Teste de integração: `participacao-reveal-atomicity.test.ts`.

**Verificação por hash**
- Hash inexistente, cross-tenant ou sem capacidade devolve a mesma resposta genérica.
- O email deixou de ser usado como fallback do telefone.
- Teste de não-enumeração: `participacoes-verify-tenant.test.ts`.

Os testes acima usam a base isolada SQLite criada por `src/__tests__/helpers/test-db.ts`; não os descrever como testes PostgreSQL. Os workflows de migration/seed e MFA em PostgreSQL são validações distintas. Nenhum destes riscos é RESOLVIDO até o job CI correspondente executar no SHA que contém todos os testes.


### Evidência adicional — DELETE e preservação financeira

A revisão do schema confirmou que a eliminação física da participação desassocia `NumeroVendido` e `AlteracaoParticipacao` (`ON DELETE SET NULL`), enquanto `Transacao.referencia` é texto sem FK e ficaria órfã. Não foram encontrados consumidores funcionais do endpoint. O handler foi alterado para bloquear hard delete com 409 depois de autenticação, tenant guard e `MANAGE_ALDEIA`. Teste: `participacao-delete-protection.test.ts` (participação paga com número/Ledger e pagamento externo pendente). Código: `9f235bf`; CI pendente.

### Risco financeiro adicional — claim para cofre

O ramo `cofre` foi corrigido no commit `aa07f499`: exige `user.aldeiaId` igual ao tenant do evento para todos os operadores, incluindo super-admin, e cria obrigatoriamente o pedido dentro da transacção. Testes no commit `bf9a8c2` cobrem aldeia nula, diferente e coincidente. CI pendente.


**DELETE — protecção de evidência (04/12/2026):** a eliminação física foi desactivada em `9f235bf`; o teste `participacao-delete-protection.test.ts` (`c36fe11`) prova preservação de número vendido, Ledger e pagamento externo pendente. Esta é uma contenção, não uma implementação de cancelamento/reembolso.


### Risco de transparência da raspadinha — resultado em claro antes da revelação

A resposta de `POST /api/participacoes` inclui o registo completo e `grid`/`hasWin`; o cliente grava o grid em `sessionStorage` e usa-o para desenhar a raspadinha. A consulta GET também devolve `seedRaspe`, `resultadoRaspe` e `dadosParticipacao`. O utilizador/operador pode inspeccionar o resultado antes de raspar. Registado em `RISK-DRAW-004`; requer arquitectura server-authoritative de revelação, não apenas remoção da seed.


### Prova pública — revelação antecipada da raspadinha

A rota pública `GET /api/participacoes/[id]/prova` devolve resultado, grid e estado de vencedor sem verificar se a raspadinha foi revelada. O fluxo novo do cliente recebe o grid no POST, guarda-o localmente e faz a raspagem no browser; não foi encontrada persistência server-side equivalente no caminho novo. O risco está registado em `RISK-DRAW-004` e exige desenho de revelação server-authoritative antes de qualquer encerramento.


### Matriz Playwright — contrato actualizado

A matriz `e2e/multi-tenant-participacoes.spec.ts` foi actualizada para 12 cenários × 4 jogos (48 casos). O cenário positivo PUT passou de alteração directa de `estadoPagamento` para entrega de prémio; foram adicionados testes que rejeitam mutações genéricas de pagamento/revelação e bloqueiam DELETE na própria aldeia. O CI desta matriz ainda não foi confirmado.


### Contrato HTTP actual

Não existe método PATCH em `src/app/api/participacoes/`. A colecção expõe GET/POST; o recurso por ID expõe GET/PUT/DELETE; os endpoints auxiliares mantêm os métodos próprios indicados na matriz.
