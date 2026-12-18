# Auditoria Raspadinha — End-to-End

SHA de referência da análise: `6a91791a848e305bd36f54108e3a7eb98be5782a`
Âmbito: raspadinha standard e raspadinha-premium; leitura de handlers, helpers, componentes, testes e workflows. Sem alterações à Neon ou a produção.

## Fluxo end-to-end

`[Criação do jogo] → [Pool persistido na configuração] → [Compra/consumo atómico do pool] → [Pagamento concluído] → [Reveal do grid] → [Claim do prémio] → [Estorno excepcional (quando elegível)]`

A raspadinha é um jogo instantâneo: não usa o ciclo de sorteio agendado commit/reveal como Rifa/Poio. O resultado de cada participação é calculado no servidor e persistido no registo da participação. O mecanismo de compromisso pré-venda genérico não deve ser confundido com o RNG instantâneo da raspadinha.

## Endpoints principais

| Método | Path | Auth | Função |
|---|---|---|---|
| GET | `/api/jogos` | Público/autenticado, com escopo por aldeia | Lista jogos paginados; remove seed e campos privados da configuração |
| POST | `/api/jogos` | Sessão + `CREATE_JOGO` | Cria jogo, prémios e pool; estado inicial `aberto` |
| GET | `/api/jogos/[id]/detail` | Público/autenticado | Detalhe sanitizado; pool completo não é devolvido |
| POST | `/api/participacoes` | Jogador/guest com dados ou operador POS | Compra, stock, pagamento e persistência de resultado |
| POST | `/api/participacoes/[id]/revelar` | Jogador proprietário (ou email verificado elegível) | Marca reveal com CAS; devolve grid já persistido |
| POST | `/api/participacoes/[id]/claim-premio` | Proprietário/operador conforme claimType | Credita carteira/cofre ou regista entrega |
| POST | `/api/participacoes/[id]/estorno-excepcional` | Super Admin | Estorno excepcional pós-resultado, com idempotency key e trilho auditável |

## Modelos Prisma e dados críticos

| Modelo | Campos/relacionamentos críticos |
|---|---|
| Jogo | `tipo`, `configuracao` (inclui pool), `precoCents`, `stockInicial`, `stockAtual`, `estado`, `eventoId`, `seedSorteio/hashSorteio` |
| Participacao | `jogoId`, `userId`, `valorPagoCents`, `estadoPagamento`, `dadosParticipacao` (grid/outcome), `revelado`, `dataRevelacao`, `ganhador`, `premioEntregue`, `resultadoRaspe` |
| Premio | `jogoId`, `nome`, `valorDinheiroAlternativeCents`, `percentagem`, `ordem` |
| User | `saldoCents`, `comissaoTotalCents`, `aldeiaId`, role |
| Transacao | ledger financeiro; referência da participação/claim |
| PosOperation | unicidade `scope + key`, hash do pedido e resposta replayável |
| AuditLog | registo de criação, compromisso, claim e operações excepcionais |

## Máquina de estados observada

- Jogo: criado directamente em `aberto`; vendas reduzem `stockAtual`; ao esgotar, fecha. A API de edição do jogo deve ser tratada como superfície de risco para alterações de configuração/pool após vendas.
- Participação: pagamento `pendente` ou `concluido`; reveal `revelado=false → true`; estorno excepcional muda pagamento para `reembolsado`.
- Prémio: `premioEntregue=false → true` no claim; a operação financeira e a alteração de estado são feitas dentro da transação do claim.

## Estado final dos 12 estágios

| # | Estágio | Estado final | Evidência / ressalva |
|---|---|---|---|
| 2.1 | Criação | DEFERIDO (idempotência + rate limit) | Deferral formal em TODO.md, commit `419d6ed24e42aa71c0a9187e3e842d8f30ea9e33`. Criação transacional e RBAC permanecem descritos; idempotência/rate limit não são declarados implementados. |
| 2.2 | Pool | OK COM RESSALVA | `src/__tests__/unit/raspadinha-critical.test.ts`; RNG criptográfico e consumo do pool descritos acima. |
| 2.3 | Commit/reveal | NÃO APLICÁVEL | Raspadinha é instantânea: resultado atribuído e persistido na compra; não usa sorteio agendado. |
| 2.4 | Ativação/listagem | CORRIGIDO EM CÓDIGO | `f9d2512d37130137fbef38341731f5921107cd37` + teste `6a91791a848e305bd36f54108e3a7eb98be5782a`; bloqueio de limites económicos após primeira venda. Validação final: 4/4 workflows SUCCESS no SHA `00402eca5b032671b0841a7c4cc91829808dd78f`. |
| 2.5 | Compra player | OK COM RESSALVA | `post-handler.ts` + teste PostgreSQL de última unidade; falta evidência isolada de todos os métodos e AuditLog dedicado de compra online. |
| 2.6 | Compra POS | DEFERIDO (recibos) + CORRIGIDO (auto-compra/auto-comissão) | Correção `26fabc78`; requisitos de recibos formalmente deferidos em TODO.md, commit `419d6ed24e42aa71c0a9187e3e842d8f30ea9e33`. |
| 2.7 | Reveal | OK COM AUDIT LOG | CAS de reveal e ownership; AuditLog `PARTICIPACAO_REVELADA` criado na mesma transação quando o CAS vence. Código `2b5ee9fce045fb7a1d1c66207a1ca95e3786be0e`; teste PostgreSQL reforçado em `93797c920af77e7ecf736fd198d7bb6b8f9bd598`. |
| 2.8 | Prémio | OK — crédito atómico + AuditLog persistente de falhas; retry automático DEFERIDO (MÉDIA) | Crédito e marcação de entrega na mesma `$transaction`; rollback completo em falha; `premioEntregue:false` + `updateMany` condicional impede duplo claim. `CLAIM_PREMIO_FALHADO` persistido no catch best-effort e teste real-DB 11/11 PASS. Retry automático permanece deferido para distinguir modalidades de entrega. |
| 2.9 | Claim/payout | DEFERIDO (recibo) | Claim atómico; formato/fiscalidade do recibo formalmente deferidos em TODO.md, commit `419d6ed24e42aa71c0a9187e3e842d8f30ea9e33`. |
| 2.10 | Estorno | OK COM LIMITAÇÃO | Super Admin, Idempotency-Key, motivo/prova, CAS e ledger transacional; não há compensação de prémio já entregue, pelo que o endpoint bloqueia esse caso. |
| 2.11 | Concorrência PostgreSQL | PASS — 5/5 cenários | Os cinco cenários passaram em PostgreSQL 16 no run CI `50305529513`, job `postgres-mfa` (`155170358319`), step `Test POS financial characterization against PostgreSQL 16`. |
| 2.12 | Segurança | DEFERIDO (4 sub-itens) | MFA endpoints admin, CSRF/CORS, PII em logs e XSS formalmente deferidos em TODO.md, commit `419d6ed24e42aa71c0a9187e3e842d8f30ea9e33`; não equivalem a controlos certificados. |

## Gaps corrigidos

| Estágio | Lacuna | Commit / evidência | Teste |
|---|---|---|---|
| 2.2 | Tier 0€ contado como vencedor | `f52dfabf` | `raspadinha-critical.test.ts` |
| 2.2 | Label de derrota não reservado | `486ef3b0` | `raspadinha-critical.test.ts` |
| 2.2 | Grelha podia conter falso trio secundário | `a09f3319` | `raspadinha-critical.test.ts` |
| 2.6 | Auto-compra POS / auto-comissão | `26fabc78` | Testes POS e regressão |
| 2.6 | Visibilidade de prémios restantes para operador | `50fdb815` | Testes de pool/operador |
| 2.4 | Imutabilidade dos limites económicos após primeira venda | `f9d2512d37130137fbef38341731f5921107cd37` | Teste de regressão `6a91791a848e305bd36f54108e3a7eb98be5782a` |
| 2.4 | Correcção de scope TypeScript em `limitesMudaram` | `fca8ef41dcb0c53917985461fbafeb665d44b274` | Typecheck CI SUCCESS no run `50305529513` |

## Decisão de reclassificação — retry de prémios (2026-12-18)

- Diagnóstico do agente no SHA de referência `00402eca5b032671b0841a7c4cc91829808dd78f`: o crédito em `claim-premio` é executado em transacção Prisma; a actualização condicional de `premioEntregue=false` impede claims concorrentes duplicados.
- Estado do crédito: **ATÓMICO** nos caminhos financeiros do claim. Uma falha antes do commit provoca rollback da transacção; não fica crédito parcial a aguardar reprocessamento.
- Prevenção de duplo crédito: **CONFIRMADA** por CAS lógico (`updateMany` com `premioEntregue:false`) e testes de concorrência PostgreSQL já documentados.
- GAP residual: **observabilidade operacional**, isto é, persistir falhas de tentativa e distinguir modalidades de entrega; não é bug financeiro demonstrado.
- Decisão: a severidade ALTA é **FECHADA COMO NÃO-BUG**. O retry automático fica **DEFERIDO — MÉDIA**, porque requer distinguir crédito revertido, pedido de cofre pendente, pagamento em dinheiro e falha de notificação. Não implementar um retry genérico que possa duplicar efeitos externos.
- Observabilidade mínima implementada: o catch de `claim-premio` grava `AuditLog.action=CLAIM_PREMIO_FALHADO`, com modalidade, mensagem de erro limitada a 1000 caracteres e timestamp; falha do próprio AuditLog é best-effort e não mascara a resposta original. Código `7b0374e844856da586b6c47678d513c7b57ff80e`.
- Teste real-DB SQLite: `regista falha do claim no AuditLog sem alterar saldo nem marcar o prémio` — PASS; ficheiro `claim-premio-validation.test.ts` 11/11 PASS no CI run `50315533907`, job `155204605974`, passo `Claim prize failure audit real-DB tests (SQLite)`. Workflow adicionado no commit `a954275d78c150690e7267d74595e27d3744455f`.
- Gates do SHA funcional `a954275d78c150690e7267d74595e27d3744455f`: CI `50315533907` SUCCESS; Audit Cycle 0 `50315533891` SUCCESS; Migration & Seed Ledger `50315533987` SUCCESS; Security Audit `50315533883` SUCCESS.
- TODO.md reclassificado no commit `68718fa78b0c83ddbbe6fb358b7ee8feaa116dbc`.

## Gaps deferidos / backlog

| Estágio | Lacuna | Severidade | Razão / acção |
|---|---|---|---|
| 2.1 | Idempotência e rate limit de criação | DEFERIDO (MÉDIA) | Criação é administrativa, baixa frequência, já tem permissão, validação, transação e AuditLog. Idempotência exige armazenamento persistente único, semântica/retenção e migration; rate limit isolado não resolve retry. TODO commit `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |

| 2.6 | Recibo universal e identidade fiscal POS (NIF/PDF/email) | DEFERIDO (MÉDIA) | Auto-compra/auto-comissão e replay POS já tratados. Recibo fiscal universal exige decisão de requisitos fiscais, privacidade e entrega; não inventar NIF/recibo legal. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.8–2.9 | Notificação/recibo e retry | DEFERIDO (MÉDIA) | Crédito é transacional/idempotente; falha antes do commit faz rollback, não existe crédito externo pendente. Notificação/recibo requer outbox transacional e retry para evitar duplicados. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.11 | Dois estornos concorrentes | DEFERIDO (MÉDIA) | Reveal concorrente adicionado em `4f16f2cd865dbf1b81f11307c84570ac5dba783c`. Estorno concorrente requer fixture de movimento original, resultado final e Super Admin; não é correcto simular com ledger incompleto. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.12 | Prova MFA, CSRF/CORS, PII e XSS | DEFERIDO (MÉDIA) | Controles são transversais; exige matriz por endpoint/role e testes cookies/origem/PII. React escapa texto por defeito, mas falta teste de payloads UI. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |

## Concorrência PostgreSQL — 5 cenários

| Cenário | Ficheiro | Estado | Evidência / Run ID |
|---|---|---|---|
| Último bilhete | `raspadinha-last-ticket-concurrency.test.ts` | PASS | Run `50305529513`, job `155170358319`; 1×201 + 1×409 |
| Claim concorrente | idem | PASS | Run `50305529513`, job `155170358319`; um crédito único |
| Reveal simultâneo reforçado | idem | PASS | Run `50305529513`, job `155170358319`; mesmo grid, um reveal, sem crédito prematuro |
| Estorno simultâneo | idem | PASS | Run `50305529513`, job `155170358319`; um estorno, um movimento REEMBOLSO e crédito único |
| Reveal + estorno | idem | PASS | Run `50305529513`, job `155170358319`; estorno bloqueado quando o resultado ainda não está final |

## Cobertura de testes e execução

| Tipo | Ficheiros / execução | Resultado observado |
|---|---|---|
| Unit | `src/__tests__/unit/raspadinha-critical.test.ts`, `raspadinha.test.ts` | Suite global do HEAD de referência: 859 PASS, 4 SKIP; testes específicos de regressão incluídos |
| Integration SQLite | `raspadinha-pool.test.ts`, `raspadinha-reveal-owner.test.ts`, `raspadinha-pos-email-required.test.ts` | Incluídos na execução de integração do workflow; resultado global CI/Audit informado |
| Concurrency PostgreSQL 16 | `src/__tests__/integration/postgres/raspadinha-last-ticket-concurrency.test.ts` | Run `50305529513`, job `155170358319`; 5/5 PASS |
| PostgreSQL pool/reveal | Ficheiros real-db acima e `jogos-pool-patch.test.ts` | Comando presente no log do job PG; não confundir presença no comando com cobertura de cada cenário |
| E2E Playwright | Suite E2E global | 308 PASS no run de referência; não afirmar que todos são específicos da raspadinha |
| Security | `.github/workflows/security-audit.yml` / run `50280355267` | SUCCESS global; não substitui os testes específicos listados em 2.12 |

## Checklist reutilizável — Euromilhões, Poio da Vaca e Rifa

### Genérico
- [ ] Criação com validação de input
- [ ] Pool determinístico/aleatoriedade criptográfica adequada ao modelo
- [ ] Commit antes de vendas (quando o jogo usa commit/reveal)
- [ ] Reveal valida hash (quando aplicável)
- [ ] Proveniência registada
- [ ] Compra atómica (débito + participação + stock)
- [ ] Idempotência de compra
- [ ] Preço vem do servidor
- [ ] Prémio calculado no servidor
- [ ] Ownership validado
- [ ] Crédito idempotente
- [ ] Concorrência testada em PostgreSQL
- [ ] Pool/seed não expostos no GET público
- [ ] Rate limit
- [ ] AuditLog em operações críticas
- [ ] Estorno revoga/compensa bilhete e prémio sem duplo benefício

### Raspadinha-específico
- [x] Grelha de 9 elementos sem falsos prémios secundários
- [x] Tier 0€ = perdedor
- [x] Nome "Sem prémio" reservado
- [x] Auto-compra POS limitada
- [x] Auto-comissão bloqueada
- [x] Prémio restante visível ao operador
- [x] Pool/configuração e limites económicos imutáveis depois da primeira venda (correção `f9d2512d`; teste `6a91791a`)
- [x] Concorrência PostgreSQL validada: dois reveals, dois estornos e reveal+estorno; 5/5 cenários PASS no run `50305529513`, job `155170358319`.

### Euromilhões-específico — auditoria Opção A (grelha 1 número)

- [x] Modelo intencional: um número 1–50 por participação; API externa fornece o primeiro número oficial. 5+2, 12 tiers, jackpot rollover, commit/reveal interno e pool determinístico: NÃO APLICÁVEIS.
- [x] Criação de grelha e preço por grelha em cêntimos; regressão do POST recorrente 5€ = 500 cêntimos corrigida.
- [x] Fecho temporal 19:30 / sorteio 21:30; getNextFriday() corrigido e fronteira testada.
- [x] Compra com Idempotency-Key, preço do jogo, rate limit e efeitos financeiros/ocupação na transacção.
- [x] Sorteio via API externa: número 1–50, data parseável e correspondência com data calendarizada; sem fallback manual.
- [x] Crédito do prémio na mesma transacção do claim do sorteio, com ledger, notificação e AuditLog; repetição não duplica crédito.
- [x] Segurança de GET público sanitizado e GET privado com auth/tenant; isolamento V-E.
- [x] Concorrência PostgreSQL: criação de nova grelha, mesmo número, último número livre, dois fechos e dois sorteios.
- [ ] Fecho parcial, idempotência/AuditLog de criação, proveniência exacta do fornecedor, fila/retry/alertas e corridas cruzadas compra+fecho/sorteio: gaps médios deferidos em `docs/EUROMILHOES_AUDIT.md` e `TODO.md`.
- [x] Limitação: V-E.8 real SKIP BLOCKED-EXTERNAL #63; caminho de sorteio exercitado com provider mockado em integração.

### Poio da Vaca-específico (preencher na auditoria própria)
- [ ] Reveal concorrente (B6.2)
- [ ] ...

### Rifa-específico (preencher na auditoria própria)
- [ ] Reveal concorrente (B6.4)
- [ ] ...


## Decisão final dos gaps médios

| Gap | Decisão | Razão |
|---|---|---|
| 2.1 | DEFERIDO | Idempotência exige storage persistente, retenção e migration; baixa frequência administrativa, com validação/transação/AuditLog existentes. |
| 2.6 | DEFERIDO | Recibo fiscal universal e NIF/PDF/email requerem requisitos fiscais e de privacidade definidos. |
| 2.8–2.9 | DEFERIDO | Crédito atómico não deixa pendência; notificação/recibo exige outbox transacional e retry anti-duplicação. |
| 2.11 | PARCIAL | Reveal concorrente adicionado; estorno concorrente deferido por exigir fixture financeira completa. |
| 2.12 | DEFERIDO | Auditoria MFA/CSRF/CORS/PII é transversal e exige matriz de segurança por endpoint/role. |

Decisões registadas em TODO.md, commit `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. Nenhuma alteração foi feita na Neon/produção. Fecho formal validado no SHA `00402eca5b032671b0841a7c4cc91829808dd78f`: 4/4 workflows obrigatórios SUCCESS e 5/5 cenários de concorrência PostgreSQL PASS. Os nove gaps deferidos constam de TODO.md.


## SHA de fecho

`00402eca5b032671b0841a7c4cc91829808dd78f`

Evidência de fecho no mesmo SHA:
- CI — Lint, Typecheck & Tests: SUCCESS, run `50305529513` (13:30:57–13:44:33 UTC; 13m36s).
- Audit — Cycle 0 (Bun / SQLite): SUCCESS, run `50305529631` (13:30:57–13:44:35 UTC; 13m38s).
- Migration & Seed Ledger Validation: SUCCESS, run `50305529554`.
- Security Audit: SUCCESS, run `50305529620`.
- Concorrência PostgreSQL 16: 5/5 PASS, CI run `50305529513`, job `postgres-mfa` (`155170358319`), step `Test POS financial characterization against PostgreSQL 16`.

Auditoria Raspadinha concluída com os estados, ressalvas e nove deferimentos documentados. O fecho não constitui certificação dos controlos explicitamente deferidos.
