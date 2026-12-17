# API HTTP — inventário e contratos

> Estado: inventário do código em `src/app/api` e leitura da especificação OpenAPI em `docs/openapi.yaml`. Este documento não substitui os contratos de cada Route Handler. A OpenAPI actual contém diferenças e omissões face à árvore de rotas; não deve ser tratada como inventário autoritativo sem regeneração e validação.

## 1. Âmbito e fontes

A API é implementada por Next.js App Router Route Handlers em `src/app/api/**/route.ts`.

Fontes consultadas:
- árvore Git recursiva de `src/app/api` no repositório;
- `docs/openapi.yaml` (OpenAPI 3.0.3, versão declarada 3.14.0);
- handlers de autenticação, participações, utilizadores, aldeias, sorteios e pagamentos;
- `src/lib/auth.ts`, módulos RBAC, rate limit e validação.

A árvore consultada contém **140 ficheiros Route Handler**. A especificação OpenAPI enumera **127 caminhos**, pelo que não cobre todos os handlers. Também há divergências nos métodos declarados e nos handlers reais. Por isso, a lista de caminhos abaixo é inventário de ficheiros, não garantia de que todos os métodos estejam correctamente descritos na OpenAPI.

## 2. Endereços base

A OpenAPI declara:
- Deployment: `https://aldeiasgames.vercel.app`
- Desenvolvimento local: `http://localhost:3000`

A disponibilidade efectiva depende do deployment e da configuração do ambiente. A existência do endereço na especificação não garante que esteja operacional.

## 3. Convenções de segurança

### 3.1 Autenticação

Os endpoints protegidos obtêm a identidade através dos helpers de sessão em `src/lib/auth.ts`. A aplicação usa cookies de autenticação e refresh; em produção são configurados como HttpOnly e Secure, com prefixos `__Host-` nos cookies aplicáveis.

Respostas comuns:
- `401`: sessão ausente, inválida ou expirada;
- `403`: identidade autenticada sem autorização para a operação ou recurso;
- `400`: payload ou parâmetros inválidos;
- `404`: recurso não encontrado ou não acessível, conforme o handler;
- `409`: conflito de estado, idempotência ou concorrência;
- `410`: endpoint legado desactivado;
- `429`: limite de pedidos excedido;
- `500`: erro interno.

Os códigos acima são padrões observados, não uma matriz garantida para todos os endpoints.

### 3.2 Autorização e multi-tenancy

A autenticação não substitui autorização. Os handlers que operam sobre recursos de uma aldeia devem validar:
1. permissão funcional do utilizador;
2. âmbito da aldeia associado à sessão;
3. ownership do recurso e relação efectiva com a aldeia;
4. estado do recurso e transição permitida.

Não confiar num `aldeiaId`, `userId`, `role` ou identificador de recurso fornecido pelo cliente como prova de autorização. A lógica central encontra-se em `src/lib/rbac` e o mapa de referência em [MULTI-TENANT-MAP](audit/MULTI-TENANT-MAP.md).

### 3.3 CSRF e rate limiting

Os endpoints mutáveis autenticados devem respeitar as protecções CSRF/origem aplicáveis ao projecto. O helper CSRF valida o token assinado enviado no cabeçalho `x-csrf-token` contra o cookie `csrf-token`.

O rate limiting está centralizado em `src/lib/rate-limit.ts`; em produção usa persistência Prisma e em desenvolvimento memória local. As categorias e limites concretos devem ser consultados no código e não inferidos a partir deste inventário.

### 3.4 Validação

Os handlers consultados validam payloads com Zod e devolvem erros de validação com HTTP 400. A validação deve ser considerada específica de cada endpoint; não existe um único schema universal para todos os pedidos.

## 4. Inventário de rotas por domínio

Os caminhos seguintes correspondem aos Route Handler files presentes na árvore consultada. Os segmentos entre parênteses rectos são parâmetros dinâmicos Next.js.

### 4.1 Administração
- `/api/admin/audit-logs`
- `/api/admin/convert-prize`
- `/api/admin/entregas-saldo`
- `/api/admin/logs`
- `/api/admin/pedidos-carregamento`
- `/api/admin/pedidos-carregamento/[id]/confirmar`
- `/api/admin/saf-t`
- `/api/admin/transacoes`
- `/api/admin/vendedores`
- `/api/admin/vendedores-stats`
- `/api/superadmin/cofre`

### 4.2 Aldeias e membros
- `/api/aldeias`
- `/api/aldeias/[id]`
- `/api/aldeias/[id]/entrar`
- `/api/aldeias/[id]/membros`
- `/api/aldeias/[id]/membros/registar`
- `/api/aldeias/[id]/membros/search`
- `/api/aldeias/[id]/membros/[userId]`
- `/api/aldeias/[id]/membros/[userId]/role`
- `/api/aldeias/[id]/pending-changes`
- `/api/aldeias/[id]/pending-changes/[changeId]`
- `/api/aldeia/[aldeiaId]/dashboard`
- `/api/pending-changes`
- `/api/public/aldeia/[slug]`

### 4.3 Autenticação, sessão e identidade
- `/api/auth/2fa`
- `/api/auth/2fa/backup/use`
- `/api/auth/apple`
- `/api/auth/apple/callback`
- `/api/auth/google`
- `/api/auth/google/callback`
- `/api/auth/forgot-password`
- `/api/auth/login`
- `/api/auth/logout`
- `/api/auth/mfa/challenge/setup`
- `/api/auth/mfa/challenge/verify`
- `/api/auth/mfa/setup`
- `/api/auth/mfa/verify`
- `/api/auth/refresh`
- `/api/auth/register`
- `/api/auth/reset-password`
- `/api/auth/reset-password/confirm`
- `/api/auth/session`
- `/api/auth/verify-email`
- `/api/me`

### 4.4 Utilizadores e RBAC
- `/api/users`
- `/api/users/[id]`
- `/api/users/password`
- `/api/users/perfil`
- `/api/users/vault-pin`
- `/api/rbac/permissions`
- `/api/rbac/roles`
- `/api/rbac/user/[id]`
- `/api/rbac/user/[id]/permissions`
- `/api/rbac/user/[id]/roles`

### 4.5 Eventos, jogos e grelhas
- `/api/eventos`
- `/api/eventos/[id]`
- `/api/eventos/templates`
- `/api/eventos/process-recurring`
- `/api/jogos`
- `/api/jogos/[id]`
- `/api/jogos/[id]/detail`
- `/api/jogos/[id]/estatisticas`
- `/api/jogos/[id]/exportar`
- `/api/jogos/[id]/numeros/[numero]`
- `/api/jogos/[id]/numeros-ocupados`
- `/api/jogos/[id]/verificar-sorteio`
- `/api/jogos/recorrentes`
- `/api/jogos/eliminar-antigos`
- `/api/apostas`
- `/api/euromilhoes/grelhas`
- `/api/euromilhoes/grelhas/[id]/fechar`
- `/api/euromilhoes/grelhas/[id]/sortear`
- `/api/euromilhoes/recorrentes`
- `/api/sorteios`
- `/api/sorteios/externo`
- `/api/sorteios/teste`
- `/api/numeros-jogados`
- `/api/ranking`

### 4.6 Participações
- `/api/participacoes`
- `/api/participacoes/verificar`
- `/api/participacoes/[id]`
- `/api/participacoes/[id]/claim-premio`
- `/api/participacoes/[id]/prova`
- `/api/participacoes/[id]/revelar`

### 4.7 Pagamentos, carteira e operações financeiras
- `/api/pagamentos/stripe`
- `/api/pagamentos/mbway`
- `/api/stripe/checkout` (legado; HTTP 410)
- `/api/stripe/refund`
- `/api/stripe/webhook`
- `/api/mbway/payment` (legado; HTTP 410)
- `/api/mbway/status`
- `/api/mbway/webhook`
- `/api/wallet`
- `/api/wallet/adjust`
- `/api/wallet/carregar`
- `/api/carregamento`
- `/api/carregamento/[id]`
- `/api/pedidos-carregamento`
- `/api/financeiro`
- `/api/comissoes`
- `/api/cofre/historico`
- `/api/cofre/levantamento`
- `/api/cofre/levantamento/[id]`
- `/api/cofre/pedido-deposito`
- `/api/cofre/pedido-deposito/[id]`
- `/api/cofre/confirmar-deposito/[id]`
- `/api/cofre/reconciliacao`
- `/api/cofre/resumo`
- `/api/vendedor/cashbox`
- `/api/vendedor/entrega-saldo`
- `/api/vendedor/saldo-angariado`
- `/api/vendedores`

### 4.8 Relatórios, analytics e exportação
- `/api/analytics/dashboard`
- `/api/analytics/game-events`
- `/api/analytics/predictiva`
- `/api/dashboard/stats`
- `/api/dashboard/vendedor`
- `/api/export`
- `/api/export/participacoes`
- `/api/export/relatorio`
- `/api/export/vendas`
- `/api/public/stats`

### 4.9 RGPD, notificações e serviços auxiliares
- `/api/rgpd/anonimizacao`
- `/api/rgpd/consentimento`
- `/api/rgpd/direito-esquecimento`
- `/api/rgpd/purga`
- `/api/notificacoes`
- `/api/notificacoes/[id]`
- `/api/push/vapid-keys`
- `/api/backup`
- `/api/health`
- `/api/setup-status`
- `/api/seed`
- `/api/verificar-publico`
- `/api/eliminacoes`
- `/api/eliminacoes/[id]`
- `/api/cron/cleanup-tokens`
- `/api/rate-limits/cleanup`

## 5. Contratos críticos verificados no código

### 5.1 Criar participações — `/api/participacoes`

O handler implementa GET e POST. O POST:
- exige sessão autenticada;
- valida o body com `createParticipacaoSchema`;
- calcula uma representação estável do pedido para a operação idempotente;
- pode criar várias participações numa operação;
- devolve os registos criados e o valor total;
- pode incluir `paymentOperationId` para o fluxo de checkout Stripe;
- suporta replay de operação POS através do registo persistido e reconstrói a resposta a partir dos IDs guardados.

O GET aplica filtros e paginação e deve restringir os resultados pelo papel e âmbito do utilizador. O acesso a participações individuais é ainda tratado em `/api/participacoes/[id]`; não assumir que a autorização do GET colectivo substitui a autorização por ID.

### 5.2 Checkout Stripe — `POST /api/pagamentos/stripe`

O handler:
- exige utilizador autenticado;
- valida o pedido com `stripePaymentSchema`;
- aceita operações de participação previamente reservadas ou carregamento de saldo;
- para participações, exige `paymentOperationId` interno e confirma ownership, estado pendente, método Stripe, jogo e montante total;
- para carregamentos, exige `Idempotency-Key` com 8 a 128 caracteres e associa a chave ao utilizador e ao hash do pedido;
- não deve aceitar um montante arbitrário sem correspondência com a operação interna.

### 5.3 Pagamento MB WAY — `POST /api/pagamentos/mbway`

O handler:
- exige sessão autenticada e valida o payload com `mbwayPaymentSchema`;
- normaliza e valida o número de telefone;
- para carregamentos exige `Idempotency-Key` (8–128 caracteres), associa-a ao utilizador e ao hash dos dados;
- limita o carregamento a 0,50 €–5.000,00 €;
- valida a participação pendente e a associação interna antes de iniciar pagamento;
- quando não existe configuração MB WAY, não inicia a cobrança externa e trata a reserva pendente conforme as regras do handler.

### 5.4 Endpoints de pagamento legados

Os handlers `POST /api/stripe/checkout` e `POST /api/mbway/payment` respondem HTTP 410 e indicam os endpoints canónicos. Não integrar novos clientes nestas rotas antigas.

### 5.5 Refresh de sessão — `POST /api/auth/refresh`

O handler obtém o refresh token do cookie, roda-o, valida o novo token, confirma que a conta existe e não está desactivada, e emite novos cookies. Para `super_admin` e `aldeia_admin`, exige estado MFA verificado e MFA activo; caso contrário revoga os refresh tokens e termina a sessão.

### 5.6 Sorteios — `/api/sorteios`

O handler consultado implementa PATCH para o fluxo de compromisso do sorteio e utiliza os utilitários SHA-256 em `src/lib/lottery-utils.ts`. Não generalizar este contrato aos fluxos de raspadinha ou Euromilhões: o handler explicita limitações para esses tipos.

## 6. OpenAPI: limitações e discrepâncias encontradas

A especificação `docs/openapi.yaml` declara OpenAPI 3.0.3 e versão 3.14.0, e identifica o script `scripts/gen-openapi.ts` como origem. Na comparação com a árvore do código:
- enumera 127 caminhos, enquanto a árvore contém 140 Route Handler files;
- não inclui rotas existentes como `/api/auth/mfa/challenge/setup`, `/api/auth/mfa/challenge/verify`, `/api/auth/session`, `/api/aldeias/[id]/membros/registar`, `/api/cofre/confirmar-deposito/[id]`, `/api/jogos/[id]/estatisticas`, `/api/jogos/[id]/exportar`, `/api/eliminacoes`, `/api/cron/cleanup-tokens` e `/api/rate-limits/cleanup`;
- descreve alguns métodos incorrectamente face ao handler consultado. Exemplo: a OpenAPI apresenta GET para `/api/pagamentos/stripe`, mas o handler actual exporta POST; apresenta GET para `/api/pagamentos/mbway`, enquanto o handler actual implementa POST;
- muitos resumos/respostas são genéricos e não descrevem schemas, autenticação, parâmetros ou erros específicos.

**Conclusão:** a OpenAPI actual é uma referência parcial e desactualizada. Não a utilizar como contrato completo para gerar clientes ou afirmar cobertura integral. A sua reconciliação com os Route Handlers deve ser uma tarefa explícita antes de depender dela externamente.

## 7. Como consultar o contrato exacto

Para uma alteração ou integração:
1. localizar o ficheiro `src/app/api/<caminho>/route.ts`;
2. identificar os métodos HTTP realmente exportados;
3. ler os schemas Zod e helpers chamados pelo handler;
4. verificar autenticação, permissões, âmbito de aldeia, CSRF e rate limit;
5. verificar transacções, idempotência, concorrência e efeitos externos;
6. verificar os testes unitários/integrados/E2E do endpoint;
7. actualizar `docs/openapi.yaml` e este inventário na mesma alteração, quando o contrato mudar.

## 8. Referências internas

- [Arquitectura](ARCHITECTURE.md)
- [Mapa multi-tenant](audit/MULTI-TENANT-MAP.md)
- [Riscos conhecidos](audit/RISCOS.md)
- [OpenAPI existente](openapi.yaml)
- [Guia operacional de agentes](../AGENTS.md)

## 9. Limitações

Este documento não descreve integralmente os schemas de entrada/saída dos 140 handlers, nem substitui testes de contrato. A listagem reflecte a árvore do repositório consultada; métodos e semântica devem ser confirmados no ficheiro individual. Não constitui garantia de disponibilidade, conformidade RGPD, segurança integral ou prontidão comercial.
