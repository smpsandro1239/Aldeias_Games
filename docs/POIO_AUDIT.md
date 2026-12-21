# Auditoria Poio da Vaca — End-to-End

- SHA do código auditado: `cd73b48ad987cab8dffb306db6e893ec0a2b90e1`
- SHA documental: gerado pelo commit desta página; workflows finais validados no SHA posterior.
- Produção/Neon: sem alterações.

## Modelo

- O jogador escolhe coordenadas do tabuleiro, identificadas por letra + número (ex.: A1).
- Dimensão configurável; predefinição 10×10.
- Sorteio por commit/reveal interno, com SHA-256 e compromisso pré-venda.
- O reveal ocorre depois do fecho; sem data de sorteio configurada, a janela abre após o fecho.
- Um resultado de coordenada por sorteio. Pode não existir vencedor se a coordenada calculada não tiver sido comprada.
- O jogo aceita configuração de prémios/valores; a criação persiste os registos `Premio`. O preço de cada quadrado usa `custoQuadradoCents` (fallback `precoCents`).
- Vencedor não garantido.
- O reveal marca o vencedor e regista proveniência/auditoria; não credita automaticamente o prémio. A entrega/conversão monetária é administrativa.

## Fluxo end-to-end

`[Criação]` → `[Compromisso pré-venda]` → `[Ativação]` → `[Compra de coordenada]` → `[Fecho]` → `[Reveal]` → `[Vencedor ou sem vencedor]` → `[Entrega administrativa]` → `[Estorno excepcional, se elegível]`

## Endpoints + autorização

| Método | Path | Auth / autorização | Função |
|---|---|---|---|
| GET | `/api/jogos` | Público apenas para eventos públicos e jogos abertos; sessão para vistas privadas/administrativas | Listagem paginada e filtrada |
| POST | `/api/jogos` | Sessão + `CREATE_JOGO` no âmbito da aldeia | Criação de jogo, prémios e compromisso pré-venda |
| POST | `/api/participacoes` | Sessão conforme método de pagamento; vendedor/admin para dinheiro | Compra de coordenadas |
| PATCH | `/api/sorteios` | Sessão + `MANAGE_ALDEIA` | Commit/fecho e validação de pagamentos |
| POST | `/api/sorteios` | Sessão + `MANAGE_ALDEIA` + janela de reveal + jogo fechado | Reveal, vencedor, AuditLog e notificações |
| POST | `/api/participacoes/[id]/estorno-excepcional` | `super_admin` + Idempotency-Key + motivo/prova | Estorno excepcional pós-resultado |

## Modelos Prisma

| Modelo | Campos críticos | Relações |
|---|---|---|
| `Jogo` | `tipo`, `configuracao`, `dimensoesCampo`, `custoQuadradoCents`, `stockInicial`, `stockAtual`, `estado`, `isFinalizado`, `seedSorteio`, `hashSorteio`, `clientSeedCommit`, `dadosVerificacao` | Evento, Participacao, Sorteio, Premio |
| `Participacao` | `dadosParticipacao`, `valorPagoCents`, `metodoPagamento`, `estadoPagamento`, `ganhador`, `premioEntregue`, `hashParticipacao`, `dadosVerificacao` | Jogo, User, Transacao, EstornoExcepcional |
| `Sorteio` | `seed`, `hash`, `commitSalt`, `clientSeedCommit`, `clientSeed`, `algorithmVersion`, `fase`, `resultado`, `revealedAt` | Jogo, VencedorSorteio |
| `VencedorSorteio` | `posicao`, `dadosVencedor`, `premioEntregue` | Sorteio |
| `Premio` | configuração/descrição/valor e associação ao jogo/aldeia | Aldeia, Jogo |
| `Transacao` | `valorCents`, `tipo`, `tipoMovimento`, `referencia`, `clientRequestId`, `estado` | User |
| `EstornoExcepcional` | `participacaoId`, `estado`, ator, motivo e referência de prova | Participacao, Transicao |

## Máquina de estados

- Jogo: `aberto` → `fechado` → `isFinalizado=true` após reveal. `eliminado`/estados administrativos são terminais ou impeditivos para compra.
- Sorteio: `pendente` → `revelado`.
- Participação: `pendente`/`processando` → `concluido`; estorno excepcional elegível: `concluido` → `reembolsado`.
- Estorno excepcional: ciclo próprio `ABERTA` → estados de análise/correção → resolução/encerramento, com transições auditadas.

## Lógica de prémios

- Um resultado de coordenada por sorteio, calculado por `hashToIndex(finalHash, totalCells)`.
- Coordenada vencedora = letra e número derivados do índice do hash.
- Vencedor = participação paga cuja coordenada coincide com a coordenada calculada.
- Máximo de um vencedor por sorteio.
- Se nenhuma participação tiver a coordenada, `vencedorId = null`; o sorteio termina sem vencedor.
- O claim do jogo e do sorteio usa `updateMany` condicional dentro de uma transação; a participação vencedora também é reclamada condicionalmente.
- Não há crédito automático de prémio no reveal. A entrega é administrativa; o fluxo de conversão monetária é coberto por E2E de ledger e prevenção de duplicação.

## Análise dos 12 estágios

| # | Estágio | Estado | Evidência |
|---:|---|---|---|
| 1 | Criação | OK COM RESSALVA | `POST /api/jogos`: validação, `CREATE_JOGO`, transação de jogo/prémios/compromisso e AuditLog. Idempotência/rate limit específico de criação não demonstrado. |
| 2 | Configuração | OK | Configuração do tabuleiro, preço por quadrado e prémios persistidos. |
| 3 | Commit/reveal | OK | `buildPreSaleCommit`/`persistPreSaleCommit` antes das vendas; validação do compromisso e da client seed no reveal. |
| 4 | Ativação/listagem | OK COM RESSALVA | `GET /api/jogos` paginado/filtrado e sanitizado; jogos públicos abertos dependem de evento público. |
| 5 | Compra player | OK | Coordenadas validadas; preço do servidor; lock/CAS de stock, validação transacional de coordenadas, débito e participação na mesma transação, Idempotency-Key e rate limit. |
| 6 | Compra POS | OK COM RESSALVA | Mesmo endpoint de compra; venda em dinheiro exige vendedor/admin autenticado e regista caixa. Recibos fiscais universais não fazem parte do fluxo auditado. |
| 7 | Fecho | OK | `PATCH /api/sorteios`: verifica pagamentos pendentes e fecha condicionalmente preservando o compromisso pré-venda. |
| 8 | Reveal | OK | `POST /api/sorteios`: hash→coordenada, CAS atómico, vencedor opcional, proveniência e AuditLog. |
| 9 | Prémio | OK COM RESSALVA | Um vencedor máximo; sem crédito automático no reveal. Entrega/conversão é administrativa. |
| 10 | Estorno | OK COM RESSALVA | Endpoint super_admin, motivo/prova, Idempotency-Key, claim condicional e ledger transacional. Pagamentos externos não são simulados por crédito interno. |
| 11 | Concorrência PostgreSQL | OK | 6/6 cenários Poio específicos PASS no CI run `50479227084`, job `155757532866`. |
| 12 | Segurança | OK COM RESSALVA | RBAC/isolamento e sanitização observados no fluxo; MFA transversal, PII em logs, CSRF/CORS e XSS não ficam certificados por esta auditoria. |

## Correcção do matcher de reveal — dívida #3 (21/12/2026)

- O matcher do reveal normaliza agora cada candidato através de `normalizeCoordenada()`, aceitando `{letra, numero}` no root e dentro de `coordenadas`, bem como o formato legacy `{x, y}` no array.
- A compra canónica persiste `{letra, numero}`; o teste Full Journey PostgreSQL executa compra e reveal HTTP reais sem mutação posterior de `dadosParticipacao`.
- Testes de contrato do matcher cobrem os três formatos. A prova de integração HTTP completa e a validação PostgreSQL ficam associadas ao CI do SHA final desta alteração.
- Sem alterações de schema/migrações ou dados de produção.

## Gaps corrigidos

| Estágio | Lacuna | Commit |
|---|---|---|
| 5/11 | Jogo fechado durante a tentativa de compra devolvia 400; conflito de estado deve ser 409. | `79593f68cc33ae3735c8d24d4330df3f411c2e0a` |
| 11 | Cobertura PostgreSQL dos cinco cenários adicionais Poio, incluindo B6.2 traduzido. | `c9838cc79da8efeafb63ca255e24d25491cbe798` e correções de fixture/harness até `cd73b48ad987cab8dffb306db6e893ec0a2b90e1` |

Nenhum bug crítico/alto financeiro ou de integridade foi demonstrado pelos cenários executados.

## Gaps deferidos

| Estágio | Lacuna | Razão | TODO.md |
|---|---|---|---|
| 1 | Idempotência/rate limit específico na criação | Operação administrativa de baixa frequência; contrato de replay/retenção deve ser global e definido, sem evidência de abuso. | `57c47c42e37a4cf399c4665c346b27cb6b1ebc0a` |
| 6 | Recibo universal/fiscal POS | Requisitos fiscais, identidade e privacidade por especificar. | Mesmo SHA |
| 9 | Retry/outbox e notificações de entrega | Reveal não credita automaticamente; automatização exige outbox e política de retry. | Mesmo SHA |
| 11 | Compra+reveal no mesmo jogo | Compra exige jogo aberto; reveal exige jogo fechado. As guardas são mutuamente exclusivas; o teste comprova compra 409 e reveal apenas sobre participações pagas. | Mesmo SHA |
| 12 | MFA transversal, PII, CSRF/CORS e XSS | Exige auditoria transversal por endpoint/role e testes dedicados. | Mesmo SHA |

## Concorrência PostgreSQL

CI run: `50479227084` — job `155757532866` — PostgreSQL 16.

| Cenário | Resultado | Run ID |
|---|---|---:|
| Coordenada concorrente (existente) | PASS | `50479227084` |
| Último quadrado livre | PASS | `50479227084` |
| Dois reveals paralelos (B6.2 em PostgreSQL) | PASS | `50479227084` |
| Dois estornos excepcionais da mesma participação | PASS | `50479227084` |
| Compra + reveal (jogo fechado; compra rejeitada; reveal só considera pagas) | PASS | `50479227084` |
| Compra independente + estorno de participação revelada | PASS | `50479227084` |

Os seis nomes exactos no log:
1. `serializa vendas concorrentes da mesma coordenada de Poio da Vaca`
2. `serializa compras concorrentes do último quadrado livre do Poio`
3. `serializa dois reveals concorrentes do Poio (B6.2 em PostgreSQL)`
4. `serializa dois estornos excepcionais concorrentes da mesma participação Poio`
5. `serializa compra e reveal concorrentes do Poio sem premiar participação não paga`
6. `serializa compra Poio independente e estorno concorrente de participação Poio já revelada`

Output Vitest no job: `Test Files 2 passed (2)`; os seis testes Poio específicos aparecem individualmente com ✓.

## Cobertura de testes

- Unit: cobertura transversal da aplicação executada pelo Audit Cycle; não foi criada uma nova suite unitária específica do Poio nesta tarefa.
- Integration PostgreSQL: seis cenários Poio específicos PASS; execução adicional do ficheiro POS caracteriza os restantes efeitos financeiros.
- Integration SQLite/real-db: cobertura existente de Poio mantida.
- E2E Playwright: A3–A8 e V-P.1–V-P.9 PASS em Audit Cycle anterior; B6.2 PASS em Playwright/Audit Cycle anterior. O equivalente PostgreSQL de B6.2 está agora PASS.
- Security: Security Audit workflow validado no SHA final; os controlos transversais listados como deferidos não são declarados certificados por isso.

## Limitações conhecidas

- O cenário compra+reveal no mesmo jogo não pode produzir compra 201 e reveal 200 simultaneamente sob as guardas actuais: compra exige `estado=aberto`; reveal exige `estado=fechado`. O teste confirma o comportamento consistente e ausência de prémio para participação não paga.
- B6.2 em Playwright não substitui PostgreSQL; o equivalente PostgreSQL foi adicionado e passou.
- A entrega do prémio é administrativa, não automática.
- Sem alterações em produção/Neon nesta auditoria.

## Nota sobre o modelo

- Poio da Vaca ≠ Euromilhões tradicional 5+2 ≠ Raspadinha.
- Poio usa coordenadas, commit/reveal interno e entrega administrativa.
- Não há garantia de vencedor: a coordenada sorteada pode não ter sido comprada.
