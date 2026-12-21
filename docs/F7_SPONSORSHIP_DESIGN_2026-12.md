# F7 — Patrocínios: design e levantamento da fundação (2026-12-20)


> **F7 — FECHADA (20/12/2026)**
>
> F7 Patrocínios é considerada **FECHADA** com base em prova real em CI.
>
> **Prova:**
> - Commit: `ed851a7f71d9536cad266389485b84ca37ed9c11`
> - Run CI: `50672544178`, job `postgres-mfa` `156359675741` — **SUCCESS**
> - Suite Blob real: **7/7 PASS, 0 SKIP, 0 FAIL**.
>
> **Entregue:**
> - Modelo `PatrocinadorJogo` + `PatrocinadorLogoCleanup`.
> - `Aldeia.patrocinioEnabled` (default false) + enforcement transaccional de uma aldeia piloto.
> - Enum `PosicaoPatrocinio` (`TOPO`, `LATERAL`, `RODAPE`, `ALL`) + regra de exclusividade de `ALL`.
> - Categorias permitidas/proibidas como proposta técnica, sujeita a revisão jurídica.
> - Fee global (15% / 1000 cêntimos) com snapshots aplicados ao registo.
> - Handlers CRUD e apresentação pública.
> - Integração Vercel Blob com suite real executada em CI.
> - UI de administração e apresentação pública.
>
> **Dívidas deferidas (não bloqueiam o fecho técnico):**
> - Consent tracking e política de privacidade dos patrocinadores — trabalho legal/user-side.
> - HTTP 500 em vez de 400/413 para validação de ficheiros inválidos no POST — dívida técnica #7, não corrigida.
> - Categorias sem revisão jurídica/fiscal final (ICSP, Banco de Portugal e IVA).
>
> Esta secção prevalece sobre os estados históricos das secções seguintes. O fecho técnico não autoriza comercialização nem substitui revisão jurídica/fiscal.

Estado: **F7 — sub-fase 1 de N (levantamento e revisão de design)**. Este documento descreve o código existente em `main` no ponto de partida `5c65d26ef59c42a4e16513f39a7fe25375e119d1`; não declara F7 concluída nem autoriza avançar para a sub-fase seguinte.

## 1. Resultado do levantamento do código real

O ponto de partida já contém uma implementação F7 substancial, anterior a esta iteração. Por isso, não foram duplicados modelos, enums, handlers, UI ou integração Blob. O âmbito pedido como “fundação” não corresponde ao estado real do repositório: vários elementos das sub-fases posteriores já estão presentes em `main`.

### Modelos e relações existentes

- `Aldeia.patrocinioEnabled Boolean @default(false)`: flag por aldeia, desligada por defeito.
- `Jogo.patrocinios PatrocinadorJogo[]` e `Aldeia.patrocinios PatrocinadorJogo[]`.
- `PatrocinadorJogo` é actualmente a entidade de associação e contém simultaneamente dados do patrocinador e da associação ao jogo: `jogoId`, `aldeiaId`, `nome`, `categoria`, `websiteUrl`, `logoUrl`, `logoBlobKey`, `posicao`, estado, datas, valor pago, fee e snapshots.
- Não existe um modelo independente `Sponsor` reutilizável entre vários jogos. A criação em jogos diferentes duplica os dados do patrocinador.
- `PatrocinadorLogoCleanup` regista chaves Blob antigas para eliminação diferida.
- `ConfiguracaoPlataforma` é uma configuração singleton por `id = "global"`, com `feePercentagem Float @default(15.0)` e `feeMinimoCents Int @default(1000)`.

### Posições

O enum Prisma `PosicaoPatrocinio` já contém exactamente `TOPO`, `LATERAL`, `RODAPE` e `ALL`. A ordem no schema é TOPO, RODAPE, LATERAL, ALL; a ordem de apresentação não deve depender da ordem lexical do enum. As migrações históricas adicionam ALL posteriormente. Não usar os aliases antigos HEADER/RESULT/FOOTER como valores contratuais.

### Categorias — proposta já codificada, sem contrato jurídico aprovado

Não foi identificado contrato jurídico/fiscal aprovado no código/documentação consultados. Existe uma classificação TypeScript em `src/lib/sponsorship/categories.ts`:

Permitidas: `RESTAURACAO`, `CAFE_BAR`, `MERCEARIA`, `PADARIA`, `FARMACIA`, `SERVICOS_LOCAIS`, `BANCO`, `SEGUROS`, `TELECOMUNICACOES`, `AUTOMOVEL`, `MODA`, `TECNOLOGIA`, `EDUCACAO`, `SAUDE`, `DESPORTO`, `OUTRO_PERMITIDO`.

Proibidas: `TABACO`, `BEBIDAS_ALCOOLICAS`, `MEDICAMENTOS_SUJEITOS_RECEITA`, `JOGOS_AZAR`, `PARTIDOS_POLITICOS`, `CRIPTOMOEDAS`, `CONTEUDO_ADULTO`, `ARMAS`, `OUTRO_PROIBIDO`.

A função `isCategoriaPermitida` valida a lista permitida; as categorias proibidas existem no enum e são rejeitadas pela criação/edição. Esta lista é uma **proposta técnica já codificada**, não parecer jurídico nem validação fiscal. Exige aprovação do utilizador e revisão jurídica antes de uso comercial/produção.

### Feature flag e autorização

- Flag: coluna `Aldeia.patrocinioEnabled`, default false. É a escolha correcta para o âmbito aldeia e não requer tabela genérica de feature flags.
- Activação: `POST /api/superadmin/aldeias/[id]/toggle-patrocinio`, com sessão e role SUPER_ADMIN, registo AuditLog.
- Gestão por jogo: `src/lib/sponsorship/route-auth.ts` usa `getFullUserFromRequest`, `requireAldeiaAccess` e `requirePermission(..., "MANAGE_ALDEIA", aldeiaId)`.
- O handler de criação também rejeita flag desligada com HTTP 403.
- A regra “apenas uma aldeia piloto activa no primeiro ano” não está imposta como limite global no código. A activação é individual por aldeia; a operação deve garantir apenas uma activação até existir mecanismo/política formal para impor isso.

### Handlers e UI já existentes (fora do âmbito pretendido para esta sub-fase)

- `src/app/api/jogos/[id]/patrocinio/route.ts`: POST/PATCH/DELETE e GET público.
- `src/app/api/admin/jogos/[id]/patrocinio/detalhe/route.ts`: detalhe/listagem administrativa.
- `src/app/api/superadmin/patrocinios/route.ts`: reporting/admin global.
- Página administrativa em `src/app/admindashboard/jogos/[id]/patrocinio/page.tsx` e componentes/hooks de administração.
- Hooks de apresentação pública e componentes para TOPO/LATERAL/RODAPE/ALL já existem nas páginas dos jogos.

O POST actual é mais amplo do que o handler mínimo descrito no pedido: recebe multipart, exige logótipo, valor pago e datas, cria a associação e AuditLog na mesma transacção. O GET público filtra estado activo e intervalo de datas. Não foi feita alteração a estes handlers nesta iteração.

### Vercel Blob

- `@vercel/blob` já consta da implementação e é usado em `src/lib/sponsorship/blob.ts`.
- Upload de patrocinadores usa `put`, prefixo `sponsors/{jogoId}/`, acesso `public`, valida assinatura/formato PNG/JPEG/WebP, dimensões e limite inferior a 200 KB.
- O endpoint exige `BLOB_READ_WRITE_TOKEN`; o valor/estado do secret não pode ser inferido do código nem foi lido nesta revisão. Portanto: integração de código existe; configuração efectiva do ambiente não confirmada.
- Não são guardadas imagens de patrocinadores em `/public`.

### Fee e snapshots

- Configuração actual: singleton global `ConfiguracaoPlataforma`, com fallback no handler para 15% e 1000 cêntimos se não houver registo.
- Cálculo em `src/lib/sponsorship/calculate-fee.ts`: percentagem arredondada ao cêntimo; aplica o maior entre percentual e mínimo, limitado ao valor pago.
- Na criação, são persistidos `feePercentagemAplicada`, `feeMinimoAplicadoCents` e `feeCents` em `PatrocinadorJogo`.
- Na edição do valor, o cálculo usa os snapshots já guardados, não a configuração global actual. Isto preserva a regra aplicada à associação original.
- A configuração actual não é village-scoped e a sua alteração/administração não foi confirmada nesta revisão. O modelo deve evoluir para uma configuração versionável e com âmbito explicitamente decidido, sem alterar snapshots históricos.
- A transferência é manual fora da plataforma; `feePaga`/referência são registo operacional, não prova de liquidação bancária.

### Dual schema e migrações

- `prisma/schema.prisma` continua a ser a fonte de verdade SQLite.
- `scripts/gen-postgres-schema.js` faz apenas a substituição do provider SQLite por PostgreSQL e escreve `prisma/schema.postgres.prisma`; o ficheiro gerado não deve ser commitado.
- Já existem migrações `20261213000000_add_sponsorship`, `20261214010000_f7_sponsorship_dates_all_position_and_logo_cleanup` e reconciliação posterior. A primeira contém SQL específico PostgreSQL (CREATE TYPE ENUM, DOUBLE PRECISION, TIMESTAMP(3)); não é uma migração SQLite portável.
- O workflow `migration-validation` aplica o histórico completo em PostgreSQL 16 e valida-o contra o schema derivado. Os testes SQLite existentes usam o mecanismo próprio de preparação de testes; a aplicação da cadeia SQL de migrações em SQLite não foi demonstrada.
- Não foi criada migração nova nesta iteração, porque os modelos e campos base já existem e duplicar a migração seria incorrecto.

## 2. Modelo recomendado para evolução (sem implementar nesta sub-fase)

### Opção conservadora recomendada

Manter `PatrocinadorJogo` como registo contratual por associação ao jogo durante a fase inicial, evitando uma migração de normalização antes de haver necessidade comprovada de reutilização. Documentar que cada associação representa um contrato/campanha e pode repetir a identidade comercial em jogos distintos.

Se a reutilização multi-jogo se tornar requisito, introduzir separadamente:
- `Sponsor`: identidade do patrocinador, categoria, URL e metadados comuns;
- `Sponsorship` (ou manter `PatrocinadorJogo` como associação): jogo, aldeia, sponsorId, posição, datas, estado, valor e snapshots de fee.

Constraints recomendadas: índices por aldeia/estado e jogo/estado; FK da associação para jogo e aldeia; validação de que o jogo pertence à aldeia através do evento; unicidade de posição activa por jogo deve considerar a semântica de ALL (não pode ser garantida por um índice simples sem definir exclusões e concorrência).

### Fee configurável para alterações legais

Antes da fase de comissão/reporting, decidir o âmbito da configuração: plataforma global, por aldeia, ou política versionada com override. Recomendação: política com versão e âmbito explícito (global como default, override aldeia opcional), com percentagem e mínimo em cêntimos; guardar no registo contratual os snapshots da versão, percentagem e mínimo usados. O cálculo actual em cêntimos pode ser reutilizado, mas o mínimo não deve ser confundido com imposto, taxa legal ou montante liquidado. Não assumir IVA nem natureza jurídica da comissão.

### Categorias

Manter a lista actual como proposta inicial apenas. Aprovação explícita do utilizador e validação jurídica são pré-condições para activar comercialmente a lista. A categoria OUTRO_PERMITIDO não deve permitir contornar a lista proibida; validar sempre a classificação e manter trilho de auditoria.

## 3. Lacunas de validação identificadas

1. Não foi localizado teste de integração F7 que crie/lista/associe registos reais em PostgreSQL 16. Os testes F7 encontrados são testes unitários de handlers com dependências Prisma/Blob/auth simuladas.
2. O job `postgres-mfa` actual não executa teste F7; os seus passos cobrem outras áreas e Full Journey.
3. Não foi demonstrada a aplicação da migração F7 em SQLite. A migração SQL inicial é PostgreSQL-específica.
4. Não foi confirmado que `BLOB_READ_WRITE_TOKEN` existe nos ambientes de deploy.
5. O limite operacional de uma única aldeia piloto não está tecnicamente imposto.
6. A semântica concorrente de `ALL` versus posições individuais precisa de uma regra explícita e teste PostgreSQL.
7. A configuração de fee global e os defaults 15%/1000 cêntimos são valores de código, não decisão legal/fiscal validada.
8. O modelo actual associa um patrocinador a um jogo e não separa identidade comercial reutilizável.

Estas lacunas devem ser tratadas antes de declarar a fundação F7 validada. A sub-fase actual não acrescenta mocks para simular prova PostgreSQL nem altera código de produção para contornar os gaps.

## 4. Sequência proposta

- **Sub-fase 1 — fundação e revisão:** levantamento, este documento, validação de migrações e contratos; completar teste PostgreSQL real e resolver compatibilidade SQLite/migrations se necessária.
- **Sub-fase 2 — consolidação administrativa:** depois de aprovação do design, rever UI/admin existente, autorização, regra de aldeia piloto e semântica de ALL; não presumir que o código existente está aprovado só por estar em main.
- **Sub-fase 3 — Blob operacional:** confirmar secrets por ambiente, política de acesso público, retenção/eliminação e limpeza de uploads órfãos; validar uploads reais em ambiente não produtivo.
- **Sub-fase 4 — fee e snapshots:** configuração versionada/âmbito aprovado, cálculo, snapshots imutáveis e testes de concorrência.
- **Sub-fase 5 — apresentação pública:** regras de exibição por posição, consentimento/contrato e acessibilidade.
- **Sub-fase 6 — E2E e piloto:** testes end-to-end, activação controlada de uma aldeia piloto e reconciliação operacional.

## 5. Decisões para revisão do utilizador

1. Aprovar ou rejeitar a lista de categorias proposta, sabendo que não é um contrato jurídico.
2. Confirmar se o patrocinador deve ser reutilizável entre jogos (modelo Sponsor separado) ou se cada associação é um contrato independente.
3. Escolher âmbito da política de fee: global, por aldeia, ou global com override por aldeia e versionamento.
4. Confirmar se o limite de uma aldeia piloto deve ser imposto no endpoint de activação.
5. Aprovar a semântica de ALL: ocupa todas as posições e exclui qualquer outro patrocínio no mesmo jogo, ou é apenas uma posição genérica.
6. Confirmar a política de exposição pública dos logótipos (Blob access public já usado pelo código).
7. Aprovar a sequência de iterações antes de alterar os componentes/UI/Blob/fee existentes.

## 6. Evidência de referência

No SHA de partida `5c65d26ef59c42a4e16513f39a7fe25375e119d1`, o workflow CI run `50569830323` terminou SUCCESS; job `postgres-mfa` ID `156038944048` terminou SUCCESS. O job gerou o schema PostgreSQL, gerou Prisma Client e preparou PostgreSQL 16; não executou testes específicos F7. O workflow de migrações `50569830268` terminou SUCCESS, validando a cadeia geral de migrações em PostgreSQL 16, mas isso não prova migração F7 em SQLite nem comportamento dos handlers F7.

A Full Journey permanece fechada e inalterada: fases 1–10 PASS; a evidência específica de fecho é independente da F7. A issue #63 (provider injectable Euromilhões) permanece fora do âmbito e OPEN.


---

## 7. Decisões aprovadas e estado técnico — actualização 2026-12-20

Esta secção prevalece sobre as propostas/questões da secção 5 acima.

### Decisões do utilizador

1. **Categorias:** aprovada a lista técnica existente como proposta. A revisão jurídica/fiscal decorre em paralelo; não equivale a parecer nem autoriza operação comercial.
2. **Identidade Sponsor:** manter `PatrocinadorJogo` per-jogo. Modelo Sponsor reutilizável é evolução futura. **Sem alteração de schema nesta iteração.**
3. **Fee:** manter configuração global configurável e snapshots existentes. Fee por aldeia só depois do piloto. **Sem alteração de schema nesta iteração.**
4. **Aldeia piloto:** máximo de uma aldeia com `patrocinioEnabled=true`; enforcement transaccional no endpoint Super Admin.
5. **ALL:** exclusivo. Ocupa o jogo inteiro e bloqueia qualquer associação individual ou outra associação ALL no mesmo jogo.
6. **Texto exacto:** “Confirmar a política de exposição pública dos logótipos (Blob access public já usado pelo código).” **Estado: aguarda decisão do utilizador — não bloqueia a sub-fase 1.** O código actual usa Blob público; esta implementação técnica não substitui a decisão de política/consentimento.
7. **Texto exacto:** “Aprovar a sequência de iterações antes de alterar os componentes/UI/Blob/fee existentes.” **Estado: deferida para a decisão de arranque da sub-fase 2; não bloqueia a sub-fase 1.** A autorização actual cobre apenas os quatro gaps técnicos desta iteração.

### Implementação desta iteração

- Regra de aldeia piloto centralizada em `src/lib/sponsorship/constraints.ts`, chamada pelo endpoint `POST /api/superadmin/aldeias/[id]/toggle-patrocinio`. A verificação, alteração e AuditLog decorrem numa transacção Prisma `Serializable`; conflito de serialização é devolvido como HTTP 409. Não foi adicionado índice nem alterado schema.
- Exclusividade ALL centralizada em `assertSponsorshipPositionAvailable`. POST e PATCH do handler de patrocínio verificam todas as associações não removidas do jogo dentro de transacção `Serializable`; conflitos devolvem HTTP 409. A apresentação pública aplica defesa adicional: se encontrar ALL, filtra qualquer posição individual legada.
- Novo teste `src/__tests__/integration/postgres/f7-sponsorship.test.ts` usa PostgreSQL real, sem mocks de Prisma/handlers. Exercita persistência das quatro posições e snapshots, política de categorias, regra piloto via serviço transaccional, exclusividade ALL e GET público real. O workflow `postgres-mfa` foi ligado explicitamente ao ficheiro.
- Limite de cobertura: este teste não executa POST/PATCH/DELETE autenticados completos do handler de administração nem o upload Vercel Blob real. Esses percursos continuam por validar em integração end-to-end. Os testes de CRUD e cleanup aqui incluídos verificam persistência Prisma/transacções, não substituem a prova HTTP do ciclo completo.
- Migrações: `Migration & Seed Ledger Validation` valida a cadeia PostgreSQL 16; Audit Cycle 0 usa SQLite via `db push`, não executa a cadeia histórica de migrações. A migração F7 inicial contém SQL PostgreSQL específico (tipos ENUM/DOUBLE PRECISION/TIMESTAMP(3)); aplicação da migração F7 em SQLite **não demonstrada e bloqueada** sem estratégia dual-schema/migrações SQLite dedicada. Não alterar migrações sem decisão/iteração própria.

### Estado dos quatro gaps após implementação

1. **Integração PostgreSQL F7 — GAP PARCIAL:** teste real adicionado e ligado ao workflow, cobrindo política, persistência, snapshots e GET público. CRUD HTTP autenticado e upload Blob real ainda sem prova.
2. **Aldeia piloto única — IMPLEMENTAÇÃO FEITA; validação CI pendente:** enforcement Opção A, transacção Serializable, AuditLog transaccional e testes PostgreSQL do serviço.
3. **ALL exclusivo — IMPLEMENTAÇÃO FEITA; validação CI pendente:** criação/edição verificam conflitos, HTTP 409, serialização e filtro público defensivo; teste PostgreSQL do helper e GET real.
4. **Migração SQLite — BLOCKED:** workflow SQLite não executa migrações históricas; migração F7 é PostgreSQL-específica. Não foi alterada.

### Próximas iterações propostas

- Sub-fase 2: decidir âmbito (CRUD HTTP autenticado/E2E, política pública de Blob/logótipos, limpeza de Blob, revisão de UI) antes de qualquer alteração.
- Sub-fase 3: validação Blob real em ambiente não produtivo, após confirmar secrets e política pública.
- Sub-fase 4: manter fee global e snapshots; qualquer mudança de âmbito/versionamento só após piloto e decisão.
- Migrações SQLite: tratar separadamente, definindo primeiro a estratégia suportada; não adaptar silenciosamente SQL PostgreSQL.
- F7 não está fechada. Activação comercial continua sujeita a revisão jurídica/fiscal e piloto controlado.

---

## 8. Fecho técnico da sub-fase 2 — actualização 2026-12-20

Esta secção prevalece sobre estados anteriores das secções 3, 4, 5 e 7 quando exista divergência.

### Decisões do utilizador — estado actualizado

- **#6 — exposição pública dos logótipos: ACEITE.** Mantém-se o comportamento actual: Vercel Blob com acesso público. Consent tracking e política de privacidade dos patrocinadores ficam registados como trabalho futuro da sub-fase 3. Não foi alterado código nesta iteração.
- **#7 — sequência: APROVADA.**
  - Sub-fase 2: completar cobertura HTTP autenticada de POST/PATCH/DELETE, fechar documentalmente a convenção SQLite/PostgreSQL e confirmar CI global verde.
  - Sub-fase 3: UI polish, Blob operacional (incluindo upload real em ambiente não produtivo), fee polish e consent tracking/política de privacidade.
  - A sub-fase 3 não está autorizada por esta decisão para arranque automático; aguarda nova instrução.
- **Gap 4 — CLOSED — by design.** A convenção do projecto é `prisma db push` para SQLite em desenvolvimento/testes e `prisma migrate` para PostgreSQL em CI/produção. A migração F7 contém SQL específico PostgreSQL e é PostgreSQL-only por convenção. Não se pretende dual-compatible migrations; não refactorizar migrações.

### Cobertura HTTP autenticada — Gap 1

O ficheiro `src/__tests__/integration/postgres/f7-sponsorship.test.ts` executa os handlers reais em PostgreSQL 16, com JWT assinado por `generateToken`, cookie `AUTH_COOKIE_NAME`, revalidação da identidade na BD e MFA activo para sessões administrativas. Não há mocks de autenticação, RBAC, handlers ou Prisma.

Foram acrescentados **19 testes Vitest que cobrem 22 cenários HTTP**:

- POST — 8 cenários: sem sessão 401; utilizador regular 403; admin da aldeia proprietária cria e persiste associação/snapshots 201; admin de outra aldeia 403; conflitos ALL↔TOPO 409; categoria proibida 400; posição inválida 400.
- PATCH — 5 cenários: sem sessão 401; admin de outra aldeia 403; TOPO→LATERAL persistido 200; promoção para ALL com posições individuais existentes 409; edição mantendo a própria posição 200.
- DELETE — 3 cenários: sem sessão 401; admin de outra aldeia 403; remoção lógica 200 com registo de cleanup de logótipo.
- Toggle Super Admin — 6 cenários: utilizador regular 403; admin de aldeia 403; Super Admin activa A 200, tentativa de activar B 409, desactiva A 200 e activa B 200.

O GET público não foi duplicado: mantém a cobertura PostgreSQL anterior.

**Fronteira Blob:** o handler HTTP real é executado, mas o adaptador externo `uploadSponsorLogo` é substituído por fixture e é definido um token de teste. Não é um upload Vercel Blob real. Esta exclusão é intencional e fica para a sub-fase 3; não declarar prova operacional do serviço Blob.

### Evidência PostgreSQL 16

- Commit de código/testes: `18bfdbc1d60635ad85385116577cecc75a574f4d`.
- CI run: `50625144028`; job `postgres-mfa`: `156211415897`, SUCCESS.
- Output real de `f7-sponsorship.test.ts`: **30 passed (30)** — 11 testes anteriores + 19 testes HTTP; zero falhas e zero skips no ficheiro F7.
- Os restantes jobs PostgreSQL executados nesse job também concluíram sem falhas.

O estado global dos workflows deve ser confirmado no HEAD documental final antes de declarar a sub-fase 2 formalmente concluída.

### Estado dos gaps e do projecto

- **Gap 1 — PASS:** handlers HTTP autenticados POST/PATCH/DELETE cobertos; upload Blob real explicitamente fora do âmbito e reservado à sub-fase 3.
- **Gap 2 — PASS, inalterado:** enforcement da aldeia piloto, transacção Serializable, AuditLog e teste PostgreSQL; o fluxo HTTP Super Admin também está agora coberto.
- **Gap 3 — PASS, inalterado:** exclusividade ALL e defesa do GET público; POST/PATCH reais agora cobertos por HTTP.
- **Gap 4 — CLOSED — by design:** convenção arquitectural documentada; sem refactor de migrações.
- **F7 global: ABERTA.** A conclusão da sub-fase 2 não fecha F7 nem autoriza a sub-fase 3.
- Full Journey fases 1–10: FECHADA e inalterada.
- Issue #63: OPEN.
- Não houve alterações ao schema Prisma, às fases 1–10, OAuth, modelo financeiro, modelo Euromilhões ou Neon/produção.
- Dívidas técnicas anteriores permanecem fora do âmbito: Issue #63/provider injectable; `Participacao.premioEntregue`; aliases Poio `x/y`; contrato temporal Rifa; response-replay do `Idempotency-Key` no estorno; rollback por falha injectada no estorno.



---

## 9. Sub-fase 3 — resultados da revisão (2026-12-20)

Esta secção regista a revisão da sub-fase 3 e prevalece sobre a sequência provisória e os estados anteriores quando exista divergência.

### 9.1 UI polish — PASS

Foi feita uma alteração pequena na página `src/app/admindashboard/jogos/[id]/patrocinio/page.tsx`:

- O botão de criação fica desactivado quando `aldeia.patrocinioEnabled=false`, evitando uma acção que o servidor recusaria.
- Erros de carregamento passam a apresentar a mensagem devolvida pelo servidor quando disponível; a área de erro usa `role="alert"`.
- O estado de carregamento usa `role="status"`, `aria-live="polite"` e texto em pt-PT.
- O upload do logótipo é marcado como obrigatório; o erro de validação tem `role="alert"`, `aria-invalid` e associação por `aria-describedby`.
- URLs temporários de preview são revogados quando o ficheiro muda ou a página desmonta.
- A resposta de criação preserva mensagens server-side; quando não existe mensagem, apresenta fallback específico para HTTP 400/409 e erro genérico para restantes falhas.

Os componentes públicos existentes já fornecem texto alternativo aos logótipos e rótulos acessíveis nas ligações externas; não foi necessário alterá-los. Não foi feito redesign nem refactor estrutural.

### 9.2 Fee review — PASS

Configuração e execução confirmadas no código:

- Configuração: registo singleton `ConfiguracaoPlataforma(id="global")`; o handler usa fallback de **15%** e **1000 cêntimos** quando não existe configuração.
- Cálculo: `src/lib/sponsorship/calculate-fee.ts`.
- Fórmula: `min(valorPagoCents, max(round(valorPagoCents × feePercentagem / 100), feeMinimoCents))`. Valor pago zero produz fee zero. Os argumentos são validados como inteiros/percentagens dentro dos limites definidos.
- Criação: guarda `feePercentagemAplicada`, `feeMinimoAplicadoCents` e `feeCents` no registo `PatrocinadorJogo`.
- Edição do valor: recalcula usando os dois snapshots guardados na associação, não a configuração global corrente. Não altera os snapshots.

Cobertura encontrada:
- **10 testes unitários** em `src/lib/sponsorship/__tests__/calculate-fee.test.ts`: 15%, 20%, mínimo quando a percentagem é inferior, valor zero, valores negativos, valor não inteiro, arredondamento ao cêntimo, percentagem/mínimo zero, percentagem acima de 100 e limite da fee ao valor total do patrocínio.
- **PostgreSQL F7:** os testes de persistência verificam os snapshots 15%/1000; o POST HTTP autenticado verifica igualmente a persistência dos snapshots. O teste F7 completo no CI anterior terminou com 30/30 PASS.
- Não foi identificado gap nos dois casos de fronteira pedidos (mínimo superior à percentagem e fee limitada ao valor pago). Não foram alterados configuração, fórmula, snapshots ou schema.

### 9.3 Vercel Blob — GAP (Opção C)

A integração de produção usa `put` de `@vercel/blob` em `src/lib/sponsorship/blob.ts`, com acesso `public`, validação do formato/dimensões e limite inferior a 200 KB. O handler exige `BLOB_READ_WRITE_TOKEN` e devolve HTTP 503 quando a variável não está configurada.

**Não foi possível provar upload real em CI:**
- O job `postgres-mfa` de `.github/workflows/ci.yml` não declara nem injecta `BLOB_READ_WRITE_TOKEN`.
- O teste PostgreSQL F7 substitui `uploadSponsorLogo` por uma fixture e define um token fictício de teste. Exercita o handler HTTP e a persistência, mas não chama Vercel Blob.
- Não foi encontrado workflow dedicado de Blob com credencial real. O valor/estado do secret GitHub não é legível através da revisão do repositório; o facto verificável é que não é passado ao processo de teste no workflow actual.

Por segurança e para evitar chamadas externas/custos sem credencial explicitamente configurada, foi escolhida **Opção C**. Não foi feito upload real nem cleanup real. Estado: **GAP — não validado em CI**.

#### Procedimento de verificação manual em ambiente não produtivo

1. Criar/seleccionar um ambiente Vercel Preview ou staging isolado; não usar produção.
2. Configurar nesse ambiente um `BLOB_READ_WRITE_TOKEN` de uma store de teste, sem imprimir o valor nos logs.
3. Usar uma aldeia e um jogo descartáveis com patrocínios activos.
4. Submeter pela página administrativa um PNG válido pequeno (menos de 200 KB) e confirmar que o POST devolve sucesso, que a associação guarda `logoUrl`/`logoBlobKey` e que o URL público responde com conteúdo de imagem.
5. Remover o registo de teste e confirmar a entrada de cleanup correspondente; executar/verificar a rotina de limpeza aplicável e confirmar na store que o objecto foi eliminado.
6. Registar ambiente, SHA/deploy, data, resultado do POST, verificação do URL e prova de eliminação. Nunca copiar o token para o relatório.

Até esta verificação ser executada com evidência, a integração Blob permanece GAP. A fixture actual não deve ser descrita como upload real ou verificação manual concluída.

### 9.4 Consent tracking e privacidade dos patrocinadores — DOCUMENTED / DEFERRED

**Estado actual:** os logótipos são publicados em Vercel Blob com acesso público. A implementação não regista consentimento nem prova de aceitação de uma política de privacidade específica do patrocinador.

**Trabalho futuro identificado:** consentimento explícito dos patrocinadores, política de privacidade, retenção/eliminação de dados e revisão de conformidade com RGPD e legislação portuguesa aplicável. A revisão jurídica deve determinar os papéis de responsável/subcontratante, finalidades, base jurídica, informação a prestar, prazos de conservação e processo de retirada/actualização do consentimento.

**Proposta técnica a validar após revisão jurídica (não aprovada nem implementada):** registo de consentimento associado ao patrocinador/campanha, com versão do texto/política aceite, identidade do actor, timestamp, finalidade e estado (activo/retirado), mantendo trilho de auditoria. Não recolher nem guardar dados adicionais antes de serem definidos a finalidade e o fundamento jurídico.

Estado: **DEFERRED — documentação apenas nesta sub-fase 3**. Nenhum consent tracking foi implementado. Requer revisão jurídica paralela antes de uso comercial.

### 9.5 Estado da sub-fase 3 e F7

| Peça | Estado | Evidência |
|---|---|---|
| UI polish | **PASS** | Melhorias limitadas na página administrativa; sem alteração dos componentes públicos |
| Fee review | **PASS** | 10 testes unitários e cobertura de snapshots PostgreSQL/HTTP existentes |
| Vercel Blob upload real | **GAP** | Opção C; credencial não injectada no job e nenhum upload real executado |
| Consent tracking | **DOCUMENTED / DEFERRED** | Requisitos futuros e proposta técnica sujeitos a revisão jurídica |

A sub-fase 3 **não está completa** porque o upload real Blob permanece GAP. A F7 **não está pronta para fecho** e continua ABERTA. Não declarar fecho formal sem resolver ou obter decisão explícita sobre este GAP e, depois, confirmação do utilizador.

Full Journey (fases 1–10) permanece FECHADA e inalterada. Issue #63 permanece OPEN. As seis dívidas técnicas P2 mantêm-se fora do âmbito e inalteradas.


---

## 10. Vercel Blob — preparação de validação real em CI (20/12/2026)

### Estado

**VALIDADO COM TOKEN REAL em CI.** O job `postgres-mfa` executou a suite sem SKIP: 7/7 testes PASS, incluindo uploads reais, leitura pública, associação BD/GET, cleanup assíncrono, conflito HTTP 409 com remoção do Blob e remoção de caminho inexistente. O token está disponível ao processo de CI; o seu valor não foi lido nem exposto. F7 permanece ABERTA até confirmação explícita do utilizador.

- Suite isolada: `src/__tests__/integration/postgres/f7-sponsorship-blob-real.test.ts`.
- Sem `vi.mock` de `@/lib/sponsorship/blob` ou `@vercel/blob`; usa handlers HTTP reais, PostgreSQL 16 e SDK Vercel Blob.
- O job `postgres-mfa` recebe `BLOB_READ_WRITE_TOKEN: ${{ secrets.BLOB_READ_WRITE_TOKEN }}`.
- O workflow executa explicitamente a nova suite.
- Condição: `it.skipIf(!hasRealBlobToken)`; o valor fictício `f7-postgres-test-blob-token` não é aceite como credencial real.
- A suite existente `f7-sponsorship.test.ts` continua isolada e com os seus mocks históricos.

### Cenários

1. **Upload efectivo:** POST multipart com campo `logo`, persistência da URL pública e HEAD 200.
2. **Associação:** `logoUrl` na BD coincide com a resposta do GET público; HEAD 200.
3. **Eliminação:** DELETE marca `PatrocinadorJogo.estado=REMOVIDO` e cria `PatrocinadorLogoCleanup` com `blobKey` e `deleteAfter`. O teste não espera 404 imediato: a eliminação de produção é assíncrona.
4. **Falhas:** validação directa do adaptador para ficheiro >200 KB, formato inválido e dimensões zero, antes de chamar o SDK; conflito HTTP 409 real após segundo upload, seguido de verificação da listagem da store; chamada SDK para caminho inexistente dentro da store de teste.
5. **Referências activas:** HEAD 200 para cada logótipo activo criado por esta suite.

**Limite importante observado no código:** o handler POST verifica a presença de `BLOB_READ_WRITE_TOKEN` antes de chamar `uploadSponsorLogo`; por isso, as validações pré-upload são exercitadas directamente no adaptador e não por POST sem secret. O adaptador lança erros de validação que o handler converte em HTTP 500, não 400/413. Não se alterou o contrato de produção para mascarar esta semântica.

### Isolamento e cleanup

- O código de produção mantém o prefixo `sponsors/{jogoId}/`; cada teste cria um `jogoId` fixture único.
- URLs efectivamente criados são acumulados e removidos por `del()` num `afterEach` protegido por `try/finally`; `afterAll` funciona como fallback para URLs cuja limpeza por teste falhe. Fixtures PostgreSQL são removidas no mesmo teardown.
- No cenário de conflito, o próprio handler executa `del(uploadedBlobKey)`; a suite verifica que não fica um segundo objecto no prefixo daquele jogo.
- O DELETE normal apenas agenda `PatrocinadorLogoCleanup`; a remoção assíncrona de produção não é executada pelo teste.
- Se o processo for terminado abruptamente antes do teardown, o `afterAll` não corre. Blobs órfãos podem permanecer; o risco está limitado ao store dedicado e deve ser monitorizado. O cleanup não pode ser garantido após morte abrupta do runner.

### Custo e quota

A suite faz **até 8 uploads por execução com secret** (incluindo o upload usado para obter o domínio da store no teste de remoção de caminho inexistente), 1 listagem, pedidos HEAD e remoções em teardown. Os deletes não têm custo de operação segundo a tabela actual, embora contem para limites de taxa. A Vercel Hobby inclui mensalmente 1 GB de armazenamento, 10.000 operações simples, 2.000 operações avançadas e 10 GB de transferência Blob; os limites são partilhados pelo projecto/conta conforme o plano e a utilização. Não é possível garantir custo zero sem conhecer o consumo agregado da conta. A recomendação é usar uma store separada, manter as imagens de teste mínimas e observar a utilização antes/depois dos runs. citeturn915568search0turn915568search3

### GAP Blob — estado

**RESOLVIDO — prova real executada.** CI run `50665898643`, job `postgres-mfa` `156340177146`, SHA `7224acf8746e806dda983012b98915683944a007`: `f7-sponsorship-blob-real.test.ts` — 7 passed, 0 skipped, 0 failed. Os seis testes que exigem token executaram efectivamente; o teste de validações locais também passou. O job terminou SUCCESS. A suite confirmou chamadas reais ao Vercel Blob. Não é necessária acção do utilizador para adicionar o secret nesta fase.

### Adicionar o secret

1. No Vercel Dashboard, abrir **Storage → Create → Blob** e criar uma store pública dedicada chamada `aldeias-games-tests`, na região escolhida para testes (idealmente a mesma de produção para reduzir variáveis regionais).
2. Abrir a store → **Settings → Tokens → Create Token** e limitar o token à store `aldeias-games-tests`. Não reutilizar o token da store de produção.
3. No GitHub, abrir `smpsandro1239/Aldeias_Games` → **Settings → Secrets and variables → Actions → New repository secret**.
4. Nome: `BLOB_READ_WRITE_TOKEN`. Valor: token da store de testes. Guardar sem o expor em logs, commits ou mensagens.
5. Depois de guardar o secret, provocar um novo push em `main` (por exemplo, um commit vazio `ci: trigger blob tests with token`) e confirmar no job `postgres-mfa` que a suite real executa sem SKIP.

**Não foi possível verificar nem criar o secret através das permissões GitHub disponíveis nesta sessão.** A criação é uma acção do utilizador.


### Evidência de execução real — 20/12/2026

- SHA executado: `238c43633a3d4910bdcd7ec264b3a09b772c76aa`.
- CI run: `50671023252`; job `postgres-mfa`: `156354911237` — SUCCESS.
- Output exacto da suite real: `Test Files 1 passed (1); Tests 7 passed (7)`; seis testes condicionados pelo token executaram sem SKIP, mais um teste de validação do adaptador.
- Os seis testes condicionados por `hasRealBlobToken` aparecem como PASS e não SKIP. Isto prova que a variável tinha uma credencial diferente do token fictício e que os fluxos reais foram executados.
- A suite verificou a listagem do prefixo após HTTP 409; a resposta do DELETE verificou o registo assíncrono sem exigir remoção imediata.
- O output não imprime o token. Não se recolheu nem registou o valor do secret.

**Conclusão técnica (histórica, substituída pelo fecho acima):** GAP operacional de upload Blob validado em CI. F7 foi formalmente fechada pelo utilizador em 20/12/2026 com base na prova indicada no bloco de fecho.


### Validação de ficheiros — status codes HTTP (21/12/2026)

A dívida #7 foi corrigida no handler **POST** de `/api/jogos/[id]/patrocinio`. O adaptador `src/lib/sponsorship/blob.ts` expõe agora `SponsorLogoValidationError` com razão tipada, evitando a classificação por texto de erro. O handler traduz exclusivamente essa excepção; erros inesperados e falhas do SDK Blob continuam no ramo HTTP 500.

| Falha de validação | Razão tipada | HTTP |
|---|---|---:|
| Logótipo com tamanho igual ou superior ao limite de 200 KB | `too_large` | **413 Payload Too Large** |
| Formato inválido, ficheiro vazio ou assinatura não suportada | `invalid_format` | **400 Bad Request** |
| Dimensões inválidas, truncadas ou não positivas | `invalid_dimensions` | **400 Bad Request** |
| Falha inesperada do SDK Blob, timeout ou erro interno | Não é `SponsorLogoValidationError` | **500 Internal Server Error** |

A resposta de validação inclui `{ error, code }`; o código corresponde à razão tipada. O fluxo de sucesso e o conflito de posição (409) não foram alterados.

**Prova HTTP:** `src/__tests__/integration/postgres/f7-sponsorship-blob-real.test.ts` executa o handler POST real, com sessão autenticada, fixtures PostgreSQL isoladas e sem mocks do adaptador ou SDK. Os três cenários novos passaram: ficheiro acima do limite → 413; conteúdo não-imagem → 400; dimensões zero → 400. A validação termina antes de qualquer chamada ao SDK Blob. A suite completa ficou em 10/10 PASS.

**Evidência CI do commit funcional** `93f7e7c7cf4bc0ac11fb566f037a0995be74cc9f`:
- CI run `50759169611` — SUCCESS, tentativa 2; `postgres-mfa` job `156641948556` — SUCCESS.
- Suite `f7-sponsorship-blob-real.test.ts`: 10 passed (10); `f7-sponsorship.test.ts`: 30 passed (30); Full Journey PostgreSQL: 16 passed (16).
- Audit Cycle 0 run `50759169695` — SUCCESS: 877 Vitest PASS; 317 Playwright PASS / 12 SKIP.
- Security Audit run `50759169530`, Migration & Seed run `50759169583` e Validate all run `50759169520` — SUCCESS.

**Âmbito PATCH:** a revisão confirmou que o PATCH usa o mesmo adaptador, mas o seu `catch` ainda transforma `SponsorLogoValidationError` em HTTP 500. Não foi alterado nesta iteração. Fica registado como dívida técnica #9, separada da dívida #7.


### Complemento — validação de ficheiros no PATCH (21/12/2026)

A dívida #9 foi corrigida no handler **PATCH** do endpoint `/api/jogos/[id]/patrocinio`. O handler reutiliza a classe `SponsorLogoValidationError` já existente em `src/lib/sponsorship/blob.ts`; não foi criada uma excepção duplicada nem alterado o adaptador.

O PATCH aceita actualizações parciais de metadados. A validação do ficheiro só ocorre quando o campo `logo` contém um ficheiro não vazio. A ordem existente foi preservada: autenticação, validação do schema/campos, identificação e existência do patrocinador, categoria e intervalo temporal, validação/upload do ficheiro e, por fim, verificação transaccional da posição. Se um pedido combinar ficheiro inválido e posição em conflito, a validação do ficheiro precede a verificação de posição; o erro do ficheiro (400/413) é devolvido primeiro. Não houve reordenação nem alteração do fluxo de sucesso ou do conflito 409.

| Método | Falha | HTTP |
|---|---|---:|
| POST e PATCH | `too_large` | **413 Payload Too Large** |
| POST e PATCH | `invalid_format` | **400 Bad Request** |
| POST e PATCH | `invalid_dimensions` | **400 Bad Request** |
| POST e PATCH | Falha inesperada/SDK | **500 Internal Server Error** |
| POST e PATCH | Conflito de posição | **409 Conflict** |

**Prova PATCH:** foram adicionados três testes HTTP reais à suite PostgreSQL Blob, sem mocks do adaptador ou SDK. Cada teste cria um patrocinador com logótipo anterior, envia um PATCH multipart com substituição inválida e verifica o status HTTP e a persistência inalterada de `logoUrl`/`logoBlobKey`. Resultados: ficheiro acima do limite → 413; conteúdo não-imagem → 400; dimensões zero → 400. A suite passou de 10 para **13/13 PASS**.

**Nota de contrato descoberta durante os testes:** o `patchSchema` exige pelo menos um campo de metadados reconhecido. Um PATCH que contenha apenas `patrocinadorId` e `logo` é rejeitado antecipadamente com HTTP 400 genérico (`Indica pelo menos um campo`), antes da validação do ficheiro. Os três testes enviam também `descricao` para alcançar a validação do logótipo. Este comportamento preexistente não foi alterado nesta dívida, por estar fora do âmbito aprovado; deverá ser decidido separadamente caso a interface tenha de suportar substituição de logótipo isolada.

**DELETE revisto:** não chama `uploadSponsorLogo` nem valida ficheiros; apenas marca a associação como removida e agenda o cleanup assíncrono. Não foi identificado bug análogo.

**Commits:** implementação `e24386639d044e54c2b8ca8dbe565f6dc0f80074`; ajuste dos testes `0ffff6b3d3f9c0e1777e3538ef7af482df8b1f2f`.

**Evidência CI do SHA `0ffff6b3d3f9c0e1777e3538ef7af482df8b1f2f`:**
- CI run `50772289769` — SUCCESS; `postgres-mfa` job `156677844093` — SUCCESS.
- `f7-sponsorship-blob-real.test.ts`: **13 passed (13)**; `f7-sponsorship.test.ts`: **30 passed (30)**; Full Journey PostgreSQL: **16 passed (16)**.
- CI Vitest: **873 passed, 4 skipped**; Playwright: **317 passed**.
- Audit Cycle 0 run `50772289785` — SUCCESS: **877 Vitest PASS**, **317 Playwright PASS**.
- Validate all run `50772289937`, Security Audit run `50772289736` e Migration & Seed run `50772289726` — SUCCESS.
- Refactor financeiro run `50772289768` — SKIPPED legítimo.


### Complemento — PATCH com substituição isolada de logótipo (21/12/2026)

A decisão funcional foi permitir que um PATCH substitua apenas o logótipo, sem exigir alterações artificiais a metadados. O handler continua a validar os campos de metadados com o mesmo schema Zod; a validação de presença mínima foi movida para o contexto multipart, onde considera uma das seguintes condições: pelo menos um campo de metadados reconhecido ou um ficheiro `logo` não vazio.

Um PATCH sem metadados e sem ficheiro continua a devolver HTTP 400, agora com a mensagem explícita: `Indica pelo menos um campo (metadados ou logótipo).` Um ficheiro vazio não conta como alteração. As restantes validações, autorização, verificação de categoria/datas, upload, transacção, conflito de posição 409 e limpeza diferida do logótipo anterior mantêm-se.

**Teste de integração:** foi acrescentado um teste HTTP PATCH real com upload Blob real (condicionado à credencial da store de testes). Confirma HTTP 200, alteração de `logoUrl`/`logoBlobKey`, preservação de todos os metadados e criação do registo `PatrocinadorLogoCleanup` para o blob anterior. Um segundo teste confirma que PATCH vazio continua a devolver 400 sem alterar o registo.

**Commits:** implementação `ae81d0888c2fa38862ef01f0a9d662f4c1999a77`; testes `76e44e826703ec72c0a15ccbc774f067714a7257`. Evidência CI será acrescentada após validação do SHA final.

**Evidência CI (SHA funcional `07047ecba0540bc38c7867d06f96b0abe68195c5`):** CI run `50787795971` SUCCESS; `postgres-mfa` job `156730228091` SUCCESS; suite Blob **15 passed (15)**, incluindo o cenário logo-only com upload Blob real e o PATCH vazio HTTP 400. `f7-sponsorship.test.ts`: 30 passed; Full Journey PostgreSQL: 16 passed. CI Vitest: 873 passed / 4 skipped; Playwright: 317 passed. Audit Cycle 0 run `50787796066` SUCCESS: 877 Vitest PASS e 317 Playwright PASS. Security Audit run `50787796076` SUCCESS (0 vulnerabilidades); Migration & Seed Ledger run `50787796112` SUCCESS; Refactor financeiro run `50787795947` SKIPPED legítimo. Todos os workflows terminaram.
