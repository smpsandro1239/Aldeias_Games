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

## Análise dos 12 estágios

| # | Estágio | Estado | Evidência / lacunas |
|---|---|---|---|
| 2.1 | Criação | LACUNA MÉDIA | `src/app/api/jogos/route.ts`: validação Zod, validação específica de tiers/limites e RBAC `CREATE_JOGO`; cria em transação e chama `logJogoWrite`. O estado inicial é `aberto`. Não foi encontrada idempotência de criação nem rate limit neste POST; concorrência de dois pedidos iguais não tem teste específico. `raspadinha-config.tsx` é UI, não substitui validação servidor. |
| 2.2 | Geração do pool | OK COM RESSALVA | `src/app/api/participacoes/_lib/raspadinha.ts`: pool gerado e guardado na configuração; consumo por venda e RNG com `crypto.randomBytes`. `raspadinha-critical.test.ts` cobre tiers 0€, nome reservado, limites e grelha. Pool é persistido, não precisa de compromisso pré-venda para jogo instantâneo. Risco de mutação posterior da configuração/pool está registado em 2.4. |
| 2.3 | Commit/reveal | NÃO APLICÁVEL AO MODELO INSTANTÂNEO | Raspadinha atribui o resultado no momento da compra, no servidor; não há sorteio agendado a revelar. O commit/reveal genérico em `sorteio-commit.ts` destina-se aos tipos configurados em `isTipoSorteioCommitReveal`; não se deve declarar falha por a raspadinha não participar nesse protocolo. A proveniência do resultado instantâneo é coberta parcialmente pelos dados persistidos da participação, mas não equivale a commit/reveal público. |
| 2.4 | Ativação/listagem | GAP CORRIGIDO (aguarda CI) | GET aplica paginação, ordenação `createdAt desc`, público só recebe jogos abertos de eventos públicos; pool/seed removidos. Detail não expõe pool completo e limita `poolRestante` a operadores da aldeia/super-admin. PUT já bloqueava alteração de prémios/stock após participações; commit `f9d2512d` estende o bloqueio aos limites económicos `maxGanhadores`, `maxPremioTotal` e `maxPremioTotalCents`, sob lock da linha do jogo. Teste novo em `jogos-pool-patch.test.ts` cobre tentativa de alterar limites depois de vendas. |
| 2.5 | Compra player | OK COM RESSALVA | `post-handler.ts`: exige `Idempotency-Key`, valida payload, preço deriva de jogo, rate limit, transação de compra, débito/stock/participação e retry transacional. Teste PG de última unidade confirma 1×201 + 1×409 e stock=0/1 participação. Falta evidência isolada de todos os métodos de pagamento e de AuditLog dedicado por compra online. |
| 2.6 | Compra POS | GAP DE COBERTURA | Correção auto-compra/auto-comissão no commit `26fabc78`; POS usa `PosOperation` com chave/hash e replay. Testes PostgreSQL POS caracterizam concorrência, replay e tenant. A auditoria do recibo e da identificação do jogador deve ser consolidada por cenário; não inferir que todos os fluxos de recibo estão provados apenas pelos workflows verdes. |
| 2.7 | Reveal | OK | `src/app/api/participacoes/[id]/revelar/route.ts`: servidor lê grid persistido, valida pagamento concluído e ownership; CAS `updateMany` com `revelado=false` e ownership; requests repetidos devolvem o mesmo grid. Rate limit aplicado. `raspadinha-reveal-owner.test.ts` cobre ownership, email não verificado, pagamento pendente, estorno e requests concorrentes/repetidos. |
| 2.8 | Atribuição do prémio | OK COM RESSALVA | Resultado e grid são persistidos na compra; claim calcula prémio a partir do grid do servidor, ignora tiers de 0€, usa guard `premioEntregue=false` e transação para impedir duplo crédito. PG testa duas claims concorrentes: uma única alteração de saldo de 500 cêntimos e uma transação. Não há evidência no conjunto revisto de notificação específica de cada claim nem de retry/timeout de prémio pendente. |
| 2.9 | Claim/payout | GAP MÉDIA | `claim-premio/route.ts` valida titularidade, tipo, tenant e estado de pagamento; claim tem rate limit e operação atómica. O claim não é um levantamento externo Stripe/MB WAY: opções são carteira/cofre/jogar novamente/pagar cliente. KYC e saque pertencem ao fluxo separado de levantamento; não se deve confundir claim com cash-out. Recibo/notificação do prémio não ficou provado por teste específico nesta auditoria. |
| 2.10 | Estorno | OK COM LIMITAÇÃO DE DESENHO | `estorno-excepcional/route.ts` restringe a Super Admin, exige Idempotency-Key, motivo e referência de prova; exige resultado final; bloqueia raspadinha com prémio já entregue sem compensação; reivindica participação por CAS e faz movimentos na transação. Refund Stripe/MB WAY externo não é convertido em crédito interno. Não há compensação implementada para prémio já entregue; é bloqueado deliberadamente. Notificações e histórico do ciclo de vida ficam sujeitos ao fluxo auditável comum. |
| 2.11 | Concorrência PostgreSQL | PARCIAL — reveal novo adicionado; estorno deferido | `raspadinha-last-ticket-concurrency.test.ts` executado no job `postgres-mfa` do run `50280355191`, comando explícito no log. 2/2 testes PASS: duas claims simultâneas creditam uma vez; duas compras do último bilhete resultam em 1×201 + 1×409, stock 0 e uma participação. Teste de dois reveals simultâneos adicionado em `4f16f2cd865dbf1b81f11307c84570ac5dba783c`: espera duas respostas 200 com grid igual e um estado persistido. Ainda não há output PostgreSQL desse novo cenário. Teste de dois estornos deferido: requer fixture de ledger original, resultado final e Super Admin reais, sem mocks de finanças. |
| 2.12 | Segurança | LACUNA MÉDIA | GET e detail removem pool/seed; reveal verifica ownership e pagamento, com rate limit; compra e claim têm rate limit; Prisma parametriza queries do fluxo observado. Ainda falta prova de MFA obrigatório no próprio endpoint de criação, teste de CORS/CSRF, revisão específica de PII em logs e teste XSS de nomes de prémios. Não foi observada query SQL raw no caminho raspadinha revisto. |

## Gaps corrigidos

| Estágio | Lacuna | Commit / evidência | Teste |
|---|---|---|---|
| 2.2 | Tier 0€ contado como vencedor | `f52dfabf` | `raspadinha-critical.test.ts` |
| 2.2 | Label de derrota não reservado | `486ef3b0` | `raspadinha-critical.test.ts` |
| 2.2 | Grelha podia conter falso trio secundário | `a09f3319` | `raspadinha-critical.test.ts` |
| 2.6 | Auto-compra POS / auto-comissão | `26fabc78` | Testes POS e regressão |
| 2.6 | Visibilidade de prémios restantes para operador | `50fdb815` | Testes de pool/operador |

## Gaps deferidos / backlog

| Estágio | Lacuna | Severidade | Razão / acção |
|---|---|---|---|
| 2.1 | Idempotência e rate limit de criação | DEFERIDO (MÉDIA) | Criação é administrativa, baixa frequência, já tem permissão, validação, transação e AuditLog. Idempotência exige armazenamento persistente único, semântica/retenção e migration; rate limit isolado não resolve retry. TODO commit `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |

| 2.6 | Recibo universal e identidade fiscal POS (NIF/PDF/email) | DEFERIDO (MÉDIA) | Auto-compra/auto-comissão e replay POS já tratados. Recibo fiscal universal exige decisão de requisitos fiscais, privacidade e entrega; não inventar NIF/recibo legal. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.8–2.9 | Notificação/recibo e retry | DEFERIDO (MÉDIA) | Crédito é transacional/idempotente; falha antes do commit faz rollback, não existe crédito externo pendente. Notificação/recibo requer outbox transacional e retry para evitar duplicados. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.11 | Dois estornos concorrentes | DEFERIDO (MÉDIA) | Reveal concorrente adicionado em `4f16f2cd865dbf1b81f11307c84570ac5dba783c`. Estorno concorrente requer fixture de movimento original, resultado final e Super Admin; não é correcto simular com ledger incompleto. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |
| 2.12 | Prova MFA, CSRF/CORS, PII e XSS | DEFERIDO (MÉDIA) | Controles são transversais; exige matriz por endpoint/role e testes cookies/origem/PII. React escapa texto por defeito, mas falta teste de payloads UI. TODO `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. |

## Cobertura de testes e execução

| Tipo | Ficheiros / execução | Resultado observado |
|---|---|---|
| Unit | `src/__tests__/unit/raspadinha-critical.test.ts`, `raspadinha.test.ts` | Suite global do HEAD de referência: 859 PASS, 4 SKIP; testes específicos de regressão incluídos |
| Integration SQLite | `raspadinha-pool.test.ts`, `raspadinha-reveal-owner.test.ts`, `raspadinha-pos-email-required.test.ts` | Incluídos na execução de integração do workflow; resultado global CI/Audit informado |
| Concurrency PostgreSQL 16 | `src/__tests__/integration/postgres/raspadinha-last-ticket-concurrency.test.ts` | Run `50280355191`, job `155086058441`; 2/2 PASS |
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
- [ ] Concorrência de dois reveals (teste adicionado `4f16f2cd`, aguarda resultado PostgreSQL) e dois estornos (deferido em TODO)

### Euromilhões-específico (preencher na auditoria própria)
- [ ] Commit/reveal por sorteio oficial e proveniência da fonte
- [ ] Fecho temporal e reconciliação de grelhas
- [ ] ...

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

Decisões registadas em TODO.md, commit `947bf9856af5021d5760dfd06b0a2b2a2e7f644c`. Nenhuma alteração foi feita na Neon/produção. O fecho formal depende da conclusão dos workflows no SHA final e da execução do novo teste PostgreSQL de reveal.
