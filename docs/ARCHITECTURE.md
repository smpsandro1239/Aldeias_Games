# Arquitectura da aplicação

> Descrição factual dos módulos consultados em `main`. Não constitui certificação de segurança, prontidão comercial ou autorização para processar pagamentos reais.

## 1. Visão geral

Aldeias Games é uma aplicação SaaS para gestão de jogos tradicionais e angariação de fundos por comunidades locais. A arquitectura observada é um monólito modular: interface, endpoints HTTP e módulos de domínio coexistem no mesmo projecto Next.js. Não foi identificada uma arquitectura de microserviços.

## 2. Stack verificada

| Camada | Tecnologia | Evidência |
|---|---|---|
| Web e API | Next.js 16 App Router | dependência `next`; Route Handlers em `src/app/api/**/route.ts` |
| UI | React 19 | `react`, `react-dom` |
| Linguagem | TypeScript | script `typecheck` |
| ORM | Prisma 6.19.3 | versões fixadas em `package.json` |
| Base de dados local/testes | SQLite | `prisma/schema.prisma` |
| Base de dados deployment | PostgreSQL | `scripts/gen-postgres-schema.js` e configuração descrita em `AGENTS.md` |
| Validação | Zod | dependência `zod` e schemas em `src/lib/validations` |
| Autenticação | jose e bcryptjs | `src/lib/auth.ts` |
| MFA | otplib TOTP | `src/lib/mfa.ts` |
| Pagamentos | Stripe e MB WAY | endpoints canónicos e webhooks |
| Testes | Vitest e Playwright | scripts em `package.json` |
| Observabilidade | Sentry condicional | instrumentação referida em `AGENTS.md` |

## 3. Estrutura lógica

```mermaid
flowchart TB
  Browser[Browser / React UI] --> Next[Next.js App Router]
  Next --> Pages[Páginas e componentes]
  Next --> API[Route Handlers /api]
  API --> Auth[Autenticação, CSRF e MFA]
  API --> RBAC[RBAC e âmbito da aldeia]
  API --> Domain[Módulos de domínio]
  Domain --> Prisma[Prisma Client]
  Prisma --> DB[(SQLite local / PostgreSQL deployment)]
  Domain <--> Providers[Stripe / MB WAY]
```

O diagrama representa dependências lógicas observadas, não a topologia física da infraestrutura.

## 4. Camada HTTP e aplicação

- Páginas e componentes estão organizados no App Router e em `src/components` e áreas de funcionalidades.
- Os endpoints são Route Handlers em `src/app/api`, com métodos HTTP exportados.
- Os payloads de rotas consultadas são validados com schemas Zod.
- `src/lib/db.ts` exporta o cliente Prisma partilhado; fora de produção reutiliza a instância em `globalThis` durante hot reload.
- Identificadores sensíveis devem ser derivados da sessão autenticada quando aplicável, não aceites cegamente do body. As regras operacionais detalhadas estão em `AGENTS.md`.

## 5. Persistência

### 5.1 SQLite e PostgreSQL

O schema versionado `prisma/schema.prisma` declara `provider = "sqlite"`. O script `scripts/gen-postgres-schema.js` lê esse ficheiro, confirma o provider SQLite e gera `prisma/schema.postgres.prisma`, substituindo-o por PostgreSQL. A configuração de deployment descrita em `AGENTS.md` gera o schema e o Prisma Client PostgreSQL.

```mermaid
flowchart TD
  S[prisma/schema.prisma<br/>SQLite versionado]
  S --> L[SQLite<br/>desenvolvimento/testes]
  S --> G[scripts/gen-postgres-schema.js]
  G --> P[prisma/schema.postgres.prisma<br/>gerado]
  P --> DB[(PostgreSQL / Neon)]
```

Alterações ao modelo têm de ser avaliadas nos dois providers. Gerar o schema PostgreSQL e aplicar alterações à base de dados de deployment são operações distintas. Não assumir que um `db push` local actualiza PostgreSQL.

### 5.2 Domínios de dados

O schema inclui modelos para utilizadores e papéis, aldeias, jogos e participações, transacções/saldos, pagamentos, auditoria, notificações, MFA, refresh tokens, operações POS/idempotência e eventos webhook. Esta lista é indicativa, não um inventário integral.

Saldo e ledger não são conceitos intercambiáveis. Os fluxos financeiros consultados mantêm movimentos de transacção e usam guardas condicionais/transacções. Para invariantes e reconciliação, consultar os documentos de auditoria financeira.

## 6. Identidade e autorização

### 6.1 Sessões

`src/lib/auth.ts` implementa JWT com `jose`, verificação de palavra-passe com bcrypt e cookies. Em produção, os cookies de autenticação e refresh usam prefixos `__Host-`, HttpOnly e Secure. O access token tem validade predefinida de 15 minutos (configurável por `JWT_EXPIRES_IN`); o refresh token dura sete dias. `POST /api/auth/refresh` roda o refresh token e consulta a persistência da sessão.

### 6.2 CSRF

`src/lib/csrf.ts` gera tokens assinados e valida a igualdade entre o cabeçalho `x-csrf-token` e o cookie `csrf-token`, verificando a assinatura. GET, HEAD e OPTIONS são tratados como métodos seguros por esta função. Os endpoints mutáveis devem continuar a aplicar os guardas CSRF/origem previstos no projecto.

### 6.3 MFA

O MFA TOTP usa otplib em `src/lib/mfa.ts`. Existe um fluxo de desafio dedicado à autenticação administrativa, com TOTP ou código de recuperação e protecção anti-replay. O endpoint genérico `/api/auth/mfa/verify` recusa o fluxo administrativo. Não concluir que todos os utilizadores têm MFA obrigatório: o código de renovação de sessão aplica verificações adicionais a `super_admin` e `aldeia_admin` quando MFA está activo.

### 6.4 RBAC e multi-tenancy

`src/lib/rbac/resolvePermissions.ts` combina papéis globais, papéis por aldeia e permissões explícitas/overrides. `checkPermission.ts` fornece guardas para permissões. `aldeia-scope.ts` define que `super_admin` pode aceder a qualquer aldeia especificada e que os restantes só podem aceder à sua própria aldeia; aldeia não especificada é rejeitada pelo helper.

A autorização funcional e o âmbito do recurso são verificações distintas. Um `aldeiaId` fornecido pelo cliente não concede acesso. Consultar [mapa de auditoria multi-tenant](audit/MULTI-TENANT-MAP.md) antes de alterar endpoints multi-tenant.

## 7. Protecção contra abuso

`src/lib/rate-limit.ts` define limites por categoria, incluindo login, registo, participações, sorteios, pagamentos e MFA. Em produção usa a tabela Prisma `RateLimit`; em desenvolvimento usa armazenamento em memória com limites mais permissivos. O identificador do cliente considera `X-Forwarded-For` e `TRUSTED_PROXY_DEPTH` em produção, com fallback conservador quando não há IP utilizável.

Embora existam dependências Upstash no `package.json`, o módulo activo consultado implementa rate limiting via Prisma/memória; não documentar Redis como backend activo sem evidência adicional.

## 8. Jogos e sorteios

O endpoint `/api/sorteios` contém uma operação PATCH para o compromisso de sorteio. `src/lib/lottery-utils.ts` implementa hashes SHA-256 para client seed, commitment e resultado final, e redução determinística do hash a um índice. O commitment inclui server seed, salt, jogo, timestamp e, quando fornecido, o compromisso da client seed.

Este mecanismo não é comum a todos os jogos: o handler consultado rejeita explicitamente commit/reveal final para Euromilhões e raspadinha, que seguem fluxos próprios. “Provably-fair” não equivale a auditoria independente nem prova que todos os fluxos de jogo foram verificados ponta a ponta.

## 9. Pagamentos e webhooks

### 9.1 Endpoints

As rotas legadas `POST /api/stripe/checkout` e `POST /api/mbway/payment` respondem HTTP 410 e indicam os endpoints canónicos. O checkout Stripe activo está em `POST /api/pagamentos/stripe`; a rota legada MB WAY indica `/api/pagamentos/mbway` como endpoint canónico.

O checkout Stripe consultado exige uma operação interna de participação ou carregamento previamente criada. Os webhooks verificam a assinatura do fornecedor antes de processar o evento.

### 9.2 Idempotência e fencing

`src/lib/webhook-helpers.ts` reclama eventos com unicidade provider/eventId, lease e token de fencing. Cada retry/reclaim recebe novo token; a conclusão é condicional ao token exacto, impedindo um worker antigo de actualizar o estado depois de perder a posse. A lease observada é de cinco minutos.

O fencing do evento não substitui idempotência financeira. Pagamentos, créditos e movimentos contabilísticos precisam de guardas e transições condicionais próprias dentro das transacções.

### 9.3 Limites operacionais

A existência de código de integração não prova que credenciais de produção estejam configuradas, que as contas dos fornecedores estejam activas ou que os pagamentos E2E estejam concluídos. Stripe e MB WAY dependem de configuração externa e validação operacional.

## 10. Auditoria e observabilidade

O schema inclui modelos de auditoria e logs de acesso. Existem bibliotecas de auditoria usadas por diferentes domínios e instrumentação Sentry condicional. Não assumir que todos os eventos são registados uniformemente; confirmar o endpoint e serviço concreto antes de depender de um evento de auditoria.

## 11. Testes e CI

Scripts disponíveis em `package.json`:
- `npm test`: Vitest;
- `npm run test:e2e`: Playwright;
- `npm run typecheck`: TypeScript;
- `npm run lint`: ESLint;
- `npm run build`: build Next.js.

Os workflows GitHub Actions incluem CI, Cycle 0, Security Audit e validação de migrations/ledger. O estado CI é temporal e deve ser consultado no GitHub; este documento não fixa um estado permanente.

## 12. Decisões e restrições arquitecturais

| Decisão observada | Consequência |
|---|---|
| Monólito modular Next.js | Preservar contratos entre endpoints, UI e domínio. |
| Schema SQLite de origem e PostgreSQL gerado | Validar alterações nos dois providers e no histórico de migrations. |
| RBAC + âmbito por aldeia | Aplicar autorização funcional e isolamento do recurso. |
| JWT curto + refresh rotativo | Preservar expiração, rotação e revogação. |
| MFA administrativo por desafio | Não contornar o fluxo MFA dedicado. |
| Rate limit Prisma em produção | Considerar concorrência/custo da tabela persistida; não presumir Redis. |
| Webhook lease + fencing | Preservar token de posse e guardas financeiras independentes. |
| Commit/reveal em jogos compatíveis | Não generalizar à raspadinha ou Euromilhões. |
| Endpoints de pagamento legados desactivados | Usar endpoints canónicos e operações internas reservadas. |

## 13. Referências internas

- [Guia de agentes e regras operacionais](../AGENTS.md)
- [Mapa multi-tenant](audit/MULTI-TENANT-MAP.md)
- [Riscos conhecidos](audit/RISCOS.md)
- [Auditoria de migrations](audit/MIGRATIONS-AUDIT.md)
- [Runbook de migrations](audit/MIGRATIONS-RUNBOOK.md)
- [Ledger dos seeds](audit/SEED-LEDGER.md)
- [OpenAPI](openapi.yaml)
- [README](../README.md)

## 14. Limitações

Esta página descreve os módulos e contratos consultados, não todos os ficheiros ou endpoints. Não constitui certificação de segurança, revisão integral de todas as rotas, garantia de disponibilidade ou autorização para operar pagamentos reais. Para afirmações de conformidade, segurança, finanças e prontidão comercial, prevalecem os relatórios de auditoria e as evidências de teste correspondentes.
