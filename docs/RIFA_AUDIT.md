# Auditoria Rifa — End-to-End

- SHA de fecho do código auditado: `8d6b94beee3a77642954da8ec2749279d337a70e`
- CI PostgreSQL 16: run `50493003367`, job `155799621039`, passo 16 — SUCCESS.
- SHA documental: gerado pelo commit desta página; workflows finais devem ser confirmados no SHA documental.
- Produção/Neon: sem alterações nesta auditoria.

## Modelo

- O jogador escolhe um ou mais números inteiros dentro do intervalo configurado (`numeroInicial`–`numeroFinal`).
- Cada número comprado origina uma participação própria; 1 participação = 1 número.
- Método de sorteio: compromisso pré-venda e reveal interno, com hash SHA-256 e seed do servidor.
- O sorteio é agendado: a configuração exige data, hora e local; o endpoint valida que a janela temporal foi atingida.
- O vencedor é escolhido por índice calculado sobre as participações com pagamento concluído, ordenadas por criação.
- Prémios configuráveis por jogo: nome, descrição, imagem, valor da alternativa monetária em cêntimos, percentagem e ordem.
- Garantia de vencedor: SIM, se existir pelo menos uma participação paga elegível.
- Sem coordenadas (≠ Poio da Vaca).

## Contrato temporal — clarificação (21/12/2026)

A data/hora configurada para o sorteio é o **instante mínimo para permitir o reveal**, não um prazo automático de venda. As vendas continuam permitidas enquanto o jogo permanecer no estado `aberto`. O administrador encerra as vendas fechando manualmente o jogo; o reveal exige simultaneamente o jogo fechado e a janela temporal atingida (`isRevealWindowOpen`).

A Opção A é o contrato adoptado e considerado by design. A Opção B — usar a data/hora para bloquear automaticamente novas vendas ou fechar o jogo — não foi adoptada; seria uma funcionalidade nova, não uma correcção de bug. Não foram alterados endpoints ou código Rifa.


## Fluxo end-to-end

`[Criação]` → `[Compromisso pré-venda]` → `[Ativação/listagem]` → `[Compra de número]` → `[Pagamento concluído]` → `[Data/hora do sorteio atingida]` → `[Reveal]` → `[Vencedor]` → `[Entrega/conversão administrativa do prémio]` → `[Estorno excecional, se elegível]`

## Endpoints + auth

| Método | Path | Auth / autorização | Função |
|---|---|---|---|
| GET | `/api/jogos` | Público para jogos abertos de eventos públicos; sessão para listagens privadas | Listagem de jogos, com filtros e paginação |
| POST | `/api/jogos` | Sessão + permissão `CREATE_JOGO` no âmbito da aldeia | Criação da Rifa, validação do intervalo, prémios e compromisso pré-venda |
| POST | `/api/participacoes` | Sessão ou dados de contacto; método de pagamento e permissões POS validados no servidor | Compra de números, pagamento e registo das participações |
| PATCH | `/api/sorteios` | Sessão + `MANAGE_ALDEIA` | Fecho do jogo, validando compromisso e pagamentos |
| POST | `/api/sorteios` | Sessão + `MANAGE_ALDEIA` no âmbito do jogo | Reveal agendado, seleção do vencedor, finalização, auditoria e notificações |
| POST | `/api/admin/convert-prize` | Administração autorizada | Conversão monetária administrativa do prémio para saldo, ledger e AuditLog |
| PUT | `/api/participacoes/[id]` | Administração autorizada | Registo de entrega física e respetiva evidência |
| POST | `/api/participacoes/[id]/estorno-excepcional` | Exclusivamente `super_admin` + Idempotency-Key + motivo e prova | Estorno excecional após resultado final |

## Modelos Prisma

| Modelo | Campos críticos | Relações |
|---|---|---|
| `Jogo` | `tipo`, `configuracao`, `precoCents`, `stockInicial`, `stockAtual`, `estado`, `isFinalizado`, `dataSorteio`, `hashSorteio`, `seedSorteio`, `clientSeedCommit`, `dadosVerificacao` | Evento, Participacao, Sorteio, Premio, NumeroVendido |
| `Participacao` | `dadosParticipacao`, `valorPagoCents`, `metodoPagamento`, `estadoPagamento`, `ganhador`, `premioEntregue`, `hashParticipacao`, `dadosVerificacao` | Jogo, User, Transacao, NumeroVendido, EstornoExcepcional |
| `NumeroVendido` | `jogoId`, `numero`, `participacaoId`; unique `[jogoId, numero]` | Jogo, Participacao |
| `Sorteio` | `seed`, `hash`, `resultado`, `fase`, `revealedAt`, `algorithmVersion`, `clientSeedCommit` | Jogo, VencedorSorteio |
| `VencedorSorteio` | `posicao`, `dadosVencedor`, `premioEntregue` | Sorteio |
| `Premio` | `nome`, `descricao`, `imagemUrl`, `valorDinheiroAlternativeCents`, `percentagem`, `ordem` | Aldeia, Jogo |
| `Transacao` | `valorCents`, `tipo`, `tipoMovimento`, `referencia`, `clientRequestId`, `estado` | User |
| `EstornoExcepcional` | participação, estado, ator, motivo e referência de prova | Participacao, transições de auditoria |

## Máquina de estados

- Jogo: `aberto` → `fechado` → `isFinalizado=true` após reveal.
- Sorteio: `pendente` → `revelado`.
- Participação: `pendente`/`processando` → `concluido`; após estorno excecional: `reembolsado`.
- Prémio: vencedor identificado no reveal; entrega física ou conversão monetária é uma operação administrativa posterior, protegida contra duplicação.

## Lógica de prémios

- O endpoint de reveal carrega apenas participações com `estadoPagamento='concluido'`, ordenadas por `createdAt`.
- Calcula `finalHash = computeFinalHash(serverSeed, clientSeed || 'no-client-seed')`.
- Índice: `hashToIndex(finalHash, participacoesPagas.length)`; o vencedor é a participação nesse índice.
- Como cada participação Rifa corresponde a um único número, todos os números efetivamente pagos têm uma oportunidade equivalente.
- Se existir pelo menos uma participação paga elegível, o índice seleciona necessariamente uma delas: vencedor garantido.
- A configuração de prémios é persistida em `Premio`: `nome`, `descricao`, `imagemUrl`, `valorDinheiroAlternativeCents`, `percentagem`, `ordem`.
- O reveal não credita automaticamente o prémio. A conversão monetária é administrativa (`POST /api/admin/convert-prize`) e credita saldo, cria movimento de ledger e AuditLog. A entrega física é igualmente administrativa e auditada.
- Idempotência: o reveal reclama jogo, sorteio e participação vencedora com `updateMany` condicionais dentro de uma transação; conversão/entrega duplicada é rejeitada.
- Sem vencedor: só seria possível se a lista de participações pagas estivesse vazia; o endpoint recusa revelar sem participações, pelo que esse estado não é um resultado normal válido.

## Análise dos 12 estágios

| # | Estágio | Estado | Evidência |
|---:|---|---|---|
| 1 | Criação | PASS | Validação do intervalo numérico, stock, data/hora/local; criação transacional do jogo, prémios e compromisso. `src/app/api/jogos/route.ts:174-205,350-417` |
| 2 | Configuração | PASS | Intervalo numérico e stock validados; prémios persistidos com os campos configuráveis. `src/app/api/jogos/route.ts:174-205,350-358`; `prisma/schema.prisma:563-580` |
| 3 | Compromisso pré-venda | PASS | Seed/hash publicados antes das vendas; compra exige compromisso pré-venda válido. `src/app/api/jogos/route.ts:413-417`; `src/app/api/participacoes/post-handler.ts:459-485` |
| 4 | Ativação/listagem | PASS | Listagem paginada e filtrada; público só vê jogos abertos de eventos públicos. `src/app/api/jogos/route.ts:49-110` |
| 5 | Compra de número | PASS | Validação de números distintos, validação transacional de números vendidos, lock/CAS de stock e constraint única por jogo+número. `src/app/api/participacoes/_lib/rifa.ts:17-43,76-92`; `src/app/api/participacoes/post-handler.ts:272,431-508,579-580`; `prisma/schema.prisma:1201-1214` |
| 6 | Pagamento/ledger | PASS | Dinheiro/saldo ficam concluídos; métodos externos permanecem pendentes até confirmação. Compra, stock, participação e movimentos são transacionais. `src/app/api/participacoes/post-handler.ts:446-508,589-620,650-700` |
| 7 | Agendamento | PASS | Data/hora/local obrigatórios na criação; reveal valida a janela com `getScheduledDrawAt` e `isRevealWindowOpen`. `src/app/api/jogos/route.ts:201-205`; `src/app/api/sorteios/route.ts:233-236`; `src/lib/sorteio-commit.ts:36-62,85-139` |
| 8 | Reveal | PASS | Exige jogo fechado e seed/compromisso válido; hash final calculado com SHA-256. `src/app/api/sorteios/route.ts:207-240,275-310` |
| 9 | Vencedor/prémio | PASS | Índice sobre participações pagas; claim atómico do vencedor; conversão monetária e entrega física administrativas, auditadas e idempotentes. `src/app/api/sorteios/route.ts:207-210,309-310,398-420`; `e2e/flow-audit-a4-rifa.spec.ts:252-331` |
| 10 | Estorno | PASS | Só super_admin; participação tem de estar paga e resultado final; claim condicional e ledger na mesma transação. `src/app/api/participacoes/[id]/estorno-excepcional/route.ts:27-49,96-155,212-286` |
| 11 | Concorrência PostgreSQL | PASS | 5/5 cenários específicos Rifa PASS em PostgreSQL 16; run `50493003367`, job `155799621039`, passo 16. |
| 12 | Segurança | PASS COM RESSALVA | Auth, `MANAGE_ALDEIA`, âmbito de aldeia, rate limit, idempotência e constraints observados nos endpoints/testes. Não equivale a certificação transversal de MFA, CSRF/CORS, XSS ou PII em todos os endpoints. `src/app/api/sorteios/route.ts:183-205`; `src/app/api/participacoes/post-handler.ts:220-272`; Security Audit run `50493003402`. |

## Gaps corrigidos

| Estágio | Lacuna | Commit |
|---|---|---|
| 11 | Fixture compra+reveal usava data/hora futura relativamente ao relógio real do reveal; passou a gerar uma data/hora uma hora no passado. | `6b5c66355fa4adf2aad0e7134330ffed59f71777` |
| 11 | Asserção de saldo assumia um débito que não ocorre quando a compra é rejeitada; reforçadas asserções de vencedor pago único, sorteio revelado, ausência de entrega automática e saldo inalterado. | `8d6b94beee3a77642954da8ec2749279d337a70e` |

O 409 original era a validação de calendário a funcionar, não um defeito no endpoint. Com a fixture corrigida, o cenário verifica a corrida real: o jogo fechado rejeita a compra (409), o reveal permitido vence (200), e apenas a participação paga é elegível.

## Gaps deferidos

| Estágio | Lacuna | Razão | TODO.md SHA |
|---|---|---|---|
| — | Nenhum gap crítico/alto específico da Rifa identificado nesta auditoria. | O fluxo coberto passou; limitações operacionais abaixo são comportamento deliberado ou cobertura transversal fora do âmbito. | — |

## Concorrência PostgreSQL

CI run: `50493003367` — job `155799621039` — PostgreSQL 16 — passo `Test POS financial characterization against PostgreSQL 16` SUCCESS.

| Cenário | Resultado | Run ID |
|---|---|---:|
| Último bilhete concorrente | PASS | `50493003367` |
| Dois reveals concorrentes (B6.4 PG) | PASS | `50493003367` |
| Dois estornos concorrentes | PASS | `50493003367` |
| Compra + reveal | PASS | `50493003367` |
| Compra + estorno | PASS | `50493003367` |

Nomes exatos dos cinco testes Rifa:
1. `serializa compras concorrentes do último bilhete livre da Rifa`
2. `serializa dois reveals concorrentes da Rifa (B6.4 em PostgreSQL)`
3. `serializa dois estornos excepcionais concorrentes da mesma participação Rifa`
4. `serializa compra e reveal concorrentes da Rifa sem premiar bilhete não pago`
5. `serializa compra Rifa independente e estorno concorrente de participação Rifa já revelada`

Output real do passo PostgreSQL: `Test Files 2 passed (2)`; `Tests 46 passed (46)`. Os cinco testes Rifa acima aparecem individualmente como ✓.

## Cobertura de testes

- Unit: 50 testes no registry/handlers de jogos; inclui validação Rifa, unicidade, 1 participação = 1 número e preparação de dados. `src/__tests__/unit/game-handlers.test.ts`.
- Integration PostgreSQL: 46/46 testes PASS no passo POS characterization; 5/5 são específicos da concorrência Rifa. Run `50493003367`.
- Integration real-db Rifa: 7 testes de correção, incluindo compra multi-número, constraint única, concorrência de 2 e 50 inserts, seleção do vencedor e números pendentes. `src/__tests__/integration/real-db/rifa-correcao.test.ts`.
- E2E Playwright: fluxo A4 Rifa com 11/11 asserts PASS; inclui criação, compra, duplicado, commit, reveal, conversão monetária, proteção contra crédito duplicado e entrega física. B6.4 — dois reveals Rifa paralelos — PASS em E2E.
- Security: Security Audit workflow associado ao SHA desta auditoria; resultado final do SHA documental registado no fecho operacional.

## Limitações conhecidas

- B6.4 em Playwright não substitui PostgreSQL; o equivalente PostgreSQL foi executado e passou.
- A compra só é permitida com o jogo `aberto`; o reveal exige jogo `fechado`. Assim, numa corrida compra+reveal com jogo já fechado, a compra recebe 409 e o reveal pode receber 200. É o contrato de estados esperado, não uma compra concorrente aceite após o sorteio.
- O reveal identifica o vencedor, mas não entrega automaticamente o prémio. Conversão monetária e entrega física são operações administrativas separadas.
- O estorno excepcional é interno e condicionado por estado, prova, autorização e disponibilidade de fundos; não demonstra reversão automática no prestador de pagamento externo.
- A ressalva de segurança acima mantém-se: esta auditoria não certifica todos os controlos transversais da aplicação.

## Nota sobre o modelo

- Rifa ≠ Poio da Vaca ≠ Euromilhões ≠ Raspadinha.
- Rifa usa bilhetes numéricos, uma participação por número, sorteio agendado e commit/reveal interno.
- O vencedor é garantido se existir pelo menos uma participação paga elegível, porque o índice é calculado sobre essa lista — não sobre números não vendidos.
- Poio usa coordenadas e pode terminar sem vencedor; Rifa não usa coordenadas e não tem esse comportamento.
