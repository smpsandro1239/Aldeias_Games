# POS-03 — Contrato de idempotência e recuperação

**Estado:** proposta técnica para revisão; não implementada.  
**Base auditada:** `main` em `5f75aae0453d5e323e592f113a73e1dcdda5d816`.  
**Âmbito:** vendas dos quatro tipos de jogo através de `POST /api/participacoes`, fila offline e associação de pagamentos externos.

## 1. Invariantes

1. Uma intenção de venda representa uma única operação de negócio, independentemente do número de tentativas HTTP.
2. A chave é criada no cliente antes da primeira tentativa e persiste até existir um estado terminal conhecido.
3. A mesma chave e o mesmo payload normalizado devolvem o mesmo resultado; a mesma chave com actor/contexto ou payload diferente devolve `409 IDEMPOTENCY_KEY_REUSED`.
4. A chave nunca é derivada de timestamp, número aleatório não criptográfico ou dados mutáveis do formulário.
5. Stock, participações, totais de jogo/evento, carteira, cashback, cashbox e movimentos financeiros são confirmados ou revertidos atomicamente.
6. Uma falha de transporte não é uma falha de negócio: a operação mantém-se recuperável.
7. Nenhum mecanismo genérico repete automaticamente mutações financeiras sem chave estável e contrato de estado.
8. O cliente só remove a operação local depois de receber ou consultar um estado terminal persistido pelo servidor.

## 2. Identidade e canonicalização

- O cliente gera um UUID v4 com `crypto.randomUUID()` uma vez por intenção e guarda-o antes do primeiro pedido.
- Envia-o no cabeçalho `Idempotency-Key`; nunca cria uma chave nova para timeout, reload, fallback offline ou retry.
- O servidor valida formato e tamanho e calcula o hash sobre um DTO canónico construído a partir dos campos aceites pelo schema, não sobre JSON arbitrário recebido.
- A canonicalização tem de preservar a semântica de cada jogo: rifa/números e grelha, Euromilhões/números e grelha, Poio/coordenadas ordenadas e raspadinha/configuração relevante. Normalizar telefone, método, quantidade, jogo, dados do cliente e versão do contrato antes do hash.
- Excluir campos voláteis (timestamps de cliente, tokens, headers, ordem irrelevante de propriedades JSON); não ordenar arrays cuja ordem tenha significado. Para conjuntos semanticamente não ordenados, normalizar explicitamente antes do hash.
- Calcular `payloadHash = SHA-256(canonicalJson)` no servidor.
- A chave tem unicidade global na BD. O registo inclui `scopeHash`, calculado a partir do tenant/jogo e do actor autenticado (ou identidade anónima derivada por HMAC de contacto normalizado + jogo/tenant). Em replay, comparar chave, scopeHash e payloadHash; não guardar telefone/email em claro para compor o âmbito.
- O contexto de aldeia/vendedor vem da sessão e do jogo validado, nunca de um `vendedorId` confiado ao body. Para utilizadores multi-aldeia, o contexto activo tem de ser resolvido e autorizado explicitamente antes da venda.

## 3. Registo persistente proposto

Modelo conceptual `PosOperation` (nomes finais a alinhar com convenções Prisma):

| Campo | Finalidade |
|---|---|
| `id` | Identificador interno |
| `idempotencyKey` | UUID recebido; unique global |
| `scopeHash` | Vincula chave a tenant/jogo/actor sem expor PII |
| `payloadHash` | Detecta reutilização da chave com outro conteúdo |
| `status` | Estado de negócio persistido |
| `jogoId`, `aldeiaId`, `actorUserId?` | Contexto auditável |
| `participacaoIds` | Relação normalizada ou JSON, conforme desenho final |
| `responseSnapshot?` | DTO terminal suficiente para replay, sem segredos |
| `paymentProvider?`, `providerReference?` | Correlação de pagamento externo |
| `createdAt`, `updatedAt`, `completedAt?` | Auditoria temporal |

Índices/restrições: unique global em `idempotencyKey`; índices por tenant, actor, jogo e estado para reconciliação. Não confiar apenas num índice por chave se o replay não validar scope e hash.

### Estados

- `COMPLETED`: venda com pagamento local confirmado (dinheiro/saldo) e efeitos financeiros commitados.
- `PENDING_PAYMENT`: participação/intenção persistida e pagamento externo ainda pendente.
- `PAYMENT_CONFIRMED`: fornecedor confirmou; falta concluir qualquer passo interno recuperável, se aplicável.
- `CANCELLED`: cancelamento confirmado e efeitos/reservas libertados de forma atómica.
- `REVIEW_REQUIRED`: estado externo ambíguo que não pode ser repetido nem libertado automaticamente.
- `FAILED_FINAL`: falha de negócio terminal sem efeitos financeiros.

Não persistir `PROCESSING` numa transacção separada como lock sem lease/recuperação. Para dinheiro/saldo, a criação da operação, efeitos financeiros e snapshot de resposta são escritos na mesma transacção: ou tudo faz commit ou nada fica reservado. Uma colisão da constraint única é resolvida fora da transacção falhada, lendo o registo já commitado e comparando scope/hash.

## 4. Fronteira transaccional

Para dinheiro e saldo:

1. Validar autenticação, permissão, CSRF, formato da chave e schema.
2. Normalizar payload e calcular scope/hash.
3. Abrir transacção PostgreSQL.
4. Criar `PosOperation` com a chave única.
5. Revalidar dentro da transacção todos os invariantes concorrentes: aldeia/ownership, estado do jogo, stock, limite, números/coordenadas/grelhas e saldo.
6. Criar participações e executar handlers.
7. Actualizar stock, totais do jogo/evento, carteira/cashback, cashbox e movimentos.
8. Criar auditoria/outbox necessária e guardar `responseSnapshot` + `COMPLETED`.
9. Commit.
10. Devolver snapshot persistido.

Se a criação da operação falhar por unique constraint, abortar essa transacção e, numa leitura separada, carregar a operação existente. Hash/scope iguais: devolver snapshot/estado actual; diferentes: 409. Não executar novamente handlers nem efeitos financeiros.

A função passada a `executeWithRetry` pode executar mais do que uma vez. Toda a reserva e efeitos têm de ser idempotentes perante retry interno e rollback; não executar emails, chamadas a fornecedores ou notificações externas dentro da transacção.

Notificações de stock esgotado: substituir chamadas ao cliente global `prisma` dentro da transacção por escrita transaccional via `tx` ou outbox; enviar fora do commit. O email de bilhete já é pós-commit: deve passar a outbox com chave única por operação/efeito para permitir recuperação sem duplicar envio.

## 5. Pagamentos externos — MB WAY / Stripe

O fluxo externo não pode ser tratado como uma venda local concluída nem manter uma transacção SQL aberta durante chamada de rede.

- Criar primeiro uma intenção persistente e uma participação em estado pendente, ligada à `PosOperation`; reservar números/stock segundo uma política explícita com prazo/expiração.
- Gerar e persistir uma referência de comerciante/correlação antes de chamar o fornecedor, se a API do fornecedor suportar essa referência.
- A chamada ao fornecedor tem de usar uma chave de idempotência própria estável, se suportada, e ser recuperável por consulta. Não repetir uma cobrança ambígua sem consultar o estado no fornecedor.
- Callback/webhook deve localizar a intenção pela referência persistida e usar claim atómico/constraint única de evento. Callback antecipado exige uma inbox durável: guardar evento autenticado ainda não correlacionável e reconciliar quando a referência for persistida; não descartar nem marcar como concluído sem aplicar a participação.
- Confirmar pagamento e actualizar estado/efeitos internos numa transacção única. Em falha ambígua, manter `REVIEW_REQUIRED`, sem libertar stock nem iniciar nova cobrança automaticamente.
- Cancelamento/expiração só liberta reserva e marca participação cancelada através de transacção com guards de estado; não apagar registos.
- Stripe e MB WAY têm contratos diferentes. Confirmar suporte real a idempotency key e referência do comerciante na integração/provider antes de assumir garantias.

**Bloqueio:** não reactivar MB WAY nos hooks antigos nem remover o fail-closed actual. O endpoint exige `participacaoId`; migrar os hooks para intenção persistida antes da cobrança.

## 6. Cliente e fila offline

Criar uma fila POS específica, não reutilizar `fetchWithRetry` genérico.

Cada item persistido inclui: chave, versão do contrato, jogo/tipo, payload completo canónico, método de pagamento, contexto necessário não sensível, estado local, tentativas/último erro e timestamps. Nunca persistir tokens, credenciais ou dados de cartão.

- IndexedDB é preferível a localStorage para fila transaccional, migrações e locking entre separadores; avaliar compatibilidade PWA/browser alvo.
- Persistir item antes do primeiro fetch.
- Um único sincronizador por origem/conta através de Web Locks ou lease IndexedDB atómico; a chave de idempotência no servidor continua a ser a última barreira.
- Resposta 2xx válida com estado terminal: marcar concluído e remover/arquivar.
- Timeout, desconexão, 5xx, JSON inválido, `success:false`, 409 de payload divergente ou 4xx de validação: não remover silenciosamente. Classificar em retry, bloqueada ou revisão; 409 de chave reutilizada exige intervenção e não deve gerar chave nova automaticamente.
- Preservar números, grelha, coordenadas, quantidade, dados de cliente e método de pagamento para os quatro tipos.
- Após reload, recuperar fila e consultar estado do servidor pela chave antes de voltar a submeter quando o resultado anterior é desconhecido.
- Offline não significa autorização para concluir pagamento externo: MB WAY/Stripe permanecem pendentes até confirmação do fornecedor.

## 7. API e códigos

- `POST /api/participacoes`: exige `Idempotency-Key` nos fluxos POS autenticados; a política para compras públicas/anónimas deve ser definida sem quebrar páginas públicas.
- `GET /api/pos/operations/:key` (ou endpoint equivalente): consulta autenticada do estado e resultado, validando scope/ownership.
- `201`: nova operação concluída; `200`: replay de resultado concluído; `202`: operação pendente de pagamento; `409`: chave reutilizada com payload/contexto diferente ou conflito de domínio explicitamente tipado; `422`: payload inválido; `5xx`: erro inesperado sem afirmar que a operação não foi commitada.
- Erros de domínio devem usar códigos estáveis, não comparações de texto localizadas.

## 8. Testes de aceitação PostgreSQL 16

Cada teste verifica, conforme o método/tipo: participações, números vendidos/ocupados, stock, totais jogo/evento, saldo/cashback, transacções, cashbox e movimentos.

1. Commit seguido de resposta perdida e replay: mesmo resultado, um conjunto de efeitos.
2. Duas chamadas concorrentes com mesma chave/payload: uma operação e mesmo resultado para ambas.
3. Mesma chave com payload diferente ou actor/tenant diferente: 409, zero efeitos adicionais.
4. Duas chaves diferentes para o mesmo número/coordenada: conflito de domínio, sem duplicação.
5. Rollback a meio da transacção: sem operação terminal nem efeitos parciais; retry posterior permitido.
6. Retry interno de transacção: sem notificações/email duplicados.
7. Reinício/reload do cliente e recuperação da fila.
8. Timeout, 5xx, resposta malformada e `success:false`: item não desaparece.
9. Duas tabs/sincronizadores: sem perda nem duplicação.
10. Payload integral de rifa, Euromilhões, Poio e raspadinha.
11. MB WAY: intenção prévia, callback duplicado, callback antecipado, timeout após aceite do fornecedor, consulta/reconciliação, cancelamento e expiração.
12. Utilizador multi-aldeia, vendedor sem permissão e isolamento entre aldeias.
13. Prova de que email/notificação/outbox não duplicam sob replay.

Os testes têm de correr no job PostgreSQL 16; SQLite não substitui a validação de concorrência PostgreSQL.

## 9. Sequência de implementação

1. Aprovar contrato e política de reserva/expiração por tipo de pagamento.
2. Confirmar schema dual SQLite/PostgreSQL e migrations reais (não apenas `db push`).
3. Implementar modelo e migração aditiva, actualizar ambos os schemas e gerar Prisma Client.
4. Extrair serviço de domínio idempotente testável; integrar endpoint sem duplicar lógica dos handlers.
5. Adicionar endpoint de consulta/reconciliação de operação.
6. Migrar os quatro hooks para criação/persistência/replay da chave e DTO completo.
7. Implementar fila IndexedDB e sincronizador exclusivo.
8. Migrar MB WAY/Stripe por fluxo de intenção e inbox/outbox, sem relaxar validações.
9. Executar suites unitárias, PostgreSQL 16, E2E e auditoria de efeitos.
10. Só integrar na main após CI, security audit e deploy/build aprovados.

## 10. Fora de âmbito / salvaguardas

- Não alterar POSView legado como substituto do fluxo activo.
- Não activar repetição automática global em `apiRequest`.
- Não criar chave nova quando o resultado anterior é desconhecido.
- Não marcar como concluída uma cobrança externa apenas porque o fornecedor aceitou o pedido.
- Não libertar stock em caso de resultado externo ambíguo.
- Não editar manualmente lockfiles nem declarar testes executados sem evidência.
- Esta especificação não autoriza ainda alterações de produção ou schema.
