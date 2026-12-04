# SECURITY — controlos, limites e resposta operacional

> Estado documentado com base no código de `main` no commit `1bd1f89ca2fce0f50eb11d7f8272b37790fe66fb` e nos registos de auditoria existentes. Esta página não é uma certificação de segurança, pentest independente ou confirmação da configuração dos ambientes externos.

## 1. Princípios de segurança

A aplicação é um SaaS multi-tenant. A segurança exige defesa em profundidade em quatro fronteiras distintas:

1. **Identidade:** autenticar a pessoa e validar a sessão.
2. **Autorização:** verificar papel/permissão para a operação concreta.
3. **Isolamento:** validar a aldeia proprietária do recurso antes de ler ou alterar dados.
4. **Integridade:** executar operações financeiras e de jogo com transacções, idempotência e registos auditáveis.

Uma verificação de papel global ou uma foreign key não substitui a autorização tenant-aware. Os handlers internos de jogo também não substituem a validação na rota HTTP.

## 2. Autenticação e sessões

Implementação observada em `src/lib/auth.ts`:

- Passwords são processadas com bcrypt; custo por omissão configurado como 12 através de `BCRYPT_COST`.
- Sessões usam JWT assinado com HS256 através de `jose`.
- `JWT_SECRET` é validado no acesso: mínimo de 32 caracteres, rejeição de placeholders conhecidos e mínimo de 12 caracteres distintos.
- Access token expira por omissão em 15 minutos; a configuração `JWT_EXPIRES_IN` pode alterar o prazo.
- Refresh token tem duração configurada de sete dias e existe fluxo de renovação em `/api/auth/refresh`.
- Cookies de sessão em produção usam prefixos `__Host-`, `HttpOnly`, `Secure`, `Path=/` e `SameSite=Strict`; os nomes de cookie são diferentes em desenvolvimento.
- Tokens com `purpose` não são aceites como sessões normais.
- Os fluxos de MFA usam desafio separado com validade de cinco minutos e `jti` de uso único registado na tabela `RateLimit`.

### MFA

A emissão de sessão administrativa para `super_admin` e `aldeia_admin` exige `mfaVerified === true`. O fluxo de desafio é distinto da sessão autenticada e revoga refresh tokens anteriores ao desafio. A evidência de testes PostgreSQL MFA está integrada no workflow CI.

Não inferir que todos os utilizadores têm MFA obrigatório: a exigência de emissão de sessão descrita no código abrange os dois papéis administrativos indicados. A política para outros papéis deve ser avaliada separadamente.

## 3. Autorização e isolamento multi-tenant

Implementação principal:
- `src/lib/rbac/aldeia-scope.ts`
- `src/lib/rbac/checkPermission.ts`
- `src/lib/rbac/resolvePermissions.ts`

Regras:
- `canAccessAldeia` permite acesso a qualquer aldeia apenas a `super_admin`; os restantes actores só podem aceder à sua própria `aldeiaId`.
- `aldeiaScopeDenied` devolve 400 quando a aldeia não está especificada e 403 quando o actor não tem âmbito.
- As permissões são resolvidas a partir de funções globais, funções associadas à aldeia e permissões explícitas. Overrides de negação removem a permissão efectiva.
- As rotas devem carregar a aldeia proprietária do recurso e passar o `aldeiaId` validado a `requirePermission` ou `requireAnyOfPermissions`, ou aplicar uma verificação equivalente antes da operação.
- A excepção global de `super_admin` é explícita; um `aldeia_admin` não é administrador global.

### Evidência e limites da auditoria multi-tenant

O registo `docs/audit/RISCOS.md` documenta a correcção de RGPD-001: exposição cross-tenant de nome, email e telefone através de `GET /api/participacoes/[id]`. A evidência pós-correcção indicada é 36/36 cenários Playwright na matriz multi-tenant (nove cenários × quatro jogos), com acessos cross-tenant recusados e controlos positivos preservados.

Esta evidência não deve ser alargada a endpoints que não foram incluídos na matriz. A própria auditoria regista operações auxiliares e superfícies que necessitam de revisão adicional. Antes de usar dados reais, confirmar deployment do commit correctivo e executar o teste controlado de isolamento no ambiente alvo.

O endpoint `GET /api/participacoes/[id]/prova` está descrito na auditoria como público por desenho. Rever cuidadosamente os campos efectivamente expostos e o contrato público antes de alterar esse comportamento.

## 4. CSRF e cookies

Implementação em `src/lib/csrf.ts`:

- Métodos `GET`, `HEAD` e `OPTIONS` não exigem token CSRF.
- Os restantes métodos exigem `x-csrf-token` e cookie `csrf-token` com valores iguais.
- O token é JWT assinado, com validade de uma hora.
- O cookie CSRF não é `HttpOnly`, para permitir ao cliente copiar o valor para o cabeçalho; em produção é `Secure`, `SameSite=Lax` e `Path=/`.
- O segredo é `CSRF_SECRET` ou, como fallback, `JWT_SECRET`.

A presença da função não prova que todas as rotas mutáveis a invocam. Confirmar a aplicação efectiva de `validateCsrf` nas rotas e fluxos que usam cookies de sessão. A utilização de `JWT_SECRET` como fallback implica que a separação criptográfica entre tokens CSRF e sessão não é garantida quando `CSRF_SECRET` não está definido.

## 5. Rate limiting

Implementação em `src/lib/rate-limit.ts`:

| Operação | Limite configurado | Janela |
| --- | ---: | --- |
| Login | 5 | 15 min |
| Registo | 3 | 60 min |
| Recuperação de password | 3 | 60 min |
| Reposição de password | 5 | 60 min |
| API genérica | 100 | 1 min |
| Participações | 20 | 1 min |
| Reclamação de prémio | 10 | 1 min |
| Sorteios | 5 | 1 min |
| Pagamentos | 10 | 1 min |
| Dois factores | 5 | 5 min |

- Produção usa a tabela Prisma `RateLimit`; desenvolvimento usa armazenamento em memória com limites dez vezes superiores.
- O identificador de cliente tenta obter o IP do cabeçalho `X-Forwarded-For`; em produção usa a profundidade `TRUSTED_PROXY_DEPTH` (por omissão 1). Se não existir IP utilizável, usa user-agent e caminho.
- `E2E_TEST=1` relaxa os limites para 100.000 pedidos; esta variável nunca deve ser activada num ambiente exposto a tráfego real.
- **Limitação de segurança relevante:** se a base de dados falhar, `checkRateLimitPrisma` falha em aberto (permite o pedido e regista erro). O rate limiting deixa, portanto, de ser uma barreira efectiva durante indisponibilidade da base de dados. Avaliar mudança para fail-closed ou controlo independente para endpoints de autenticação, recuperação de conta e pagamentos, considerando disponibilidade e risco de bloqueio.

As dependências Upstash presentes em `package.json` não significam que o rate limiter activo use Redis; o código observado usa Prisma em produção.

## 6. Webhooks, pagamentos e operações de jogo

Os fluxos de pagamento e de jogo devem preservar:
- validação da assinatura/origem do webhook;
- unicidade do evento externo e processamento idempotente;
- transacção atómica para reservar/confirmar operações internas;
- validação do estado e do valor antes de creditar saldo;
- segregação entre operações pendentes, confirmadas e falhadas;
- registos de auditoria e possibilidade de reconciliação.

O schema declara unicidade composta de `WebhookEvent(provider, eventId)` e `PosOperation(scope, key)`. A existência dos índices é uma garantia de unicidade no armazenamento, não prova isolada de que todos os handlers verificam correctamente assinatura, montante, moeda, estado e replay. Consultar `docs/API.md`, `docs/ARCHITECTURE.md` e os handlers de cada integração para o contrato concreto.

Os testes internos com mocks não equivalem a E2E com os adquirentes. Os riscos `RISK-PAY-001` e `RISK-PAY-002` continuam abertos: Stripe test mode e MB WAY sandbox não estão configurados/validados com credenciais reais. Não declarar pagamentos externos integralmente certificados.

## 7. Cabeçalhos, segredos e configuração

- O segredo JWT é obrigatório e validado pelo código; gerar um segredo aleatório forte, nunca reutilizar o valor ilustrativo de `.env.example`.
- `.env.example` contém valores demonstrativos e placeholders. Não copiar placeholders para ambientes partilhados ou produção.
- Guardar segredos em GitHub Secrets/Vercel Environment Variables ou gestor aprovado, nunca no repositório, logs, tickets ou artefactos.
- Separar credenciais de desenvolvimento, teste e produção. Usar credenciais de teste para Stripe/MB WAY até aprovação de go-live.
- Confirmar configuração real de TLS, domínios, CORS, CSP, HSTS e restantes cabeçalhos na plataforma de deploy. Não foi identificada uma implementação autónoma de `src/lib/security-headers.ts` na árvore/caminho consultado; esta documentação não afirma que esses cabeçalhos estão activos.
- Confirmar que `TRUSTED_PROXY_DEPTH` corresponde à cadeia real de proxies. Uma configuração errada pode causar rate limiting ineficaz ou bloquear utilizadores.
- Nunca expor connection strings ou segredos em outputs de diagnóstico.

## 8. Auditoria de dependências e CI

O workflow `.github/workflows/security-audit.yml`:
- executa em push para `main`, pull requests e semanalmente;
- corre `npm audit --audit-level=critical`;
- recolhe `npm-audit.json` e relatório ESLint como artefactos;
- valida sintaxe YAML e workflows GitHub Actions.

**Interpretação do gate:** o workflow falha perante vulnerabilidades CRITICAL; findings HIGH e MODERATE são reportados, mas não bloqueiam este gate por si só. Um resultado SUCCESS não significa ausência de vulnerabilidades. Consultar o artefacto `npm-audit.json`, issue #41 e `docs/audit/RISCOS.md` para o estado conhecido. Não actualizar dependências major nem aplicar overrides sem avaliar compatibilidade, lockfile, testes e impacto Prisma.

## 9. Riscos e bloqueios conhecidos

| Risco | Estado registado | Consequência / condição de fecho |
| --- | --- | --- |
| RGPD-001 / exposição cross-tenant em participações | Corrigido no código e testes | Confirmar deployment no ambiente alvo e isolamento antes de dados reais |
| AUDIT-MT-001 / superfícies auxiliares | Parcial em partes da revisão estática | Completar revisão dos endpoints e testes E2E em falta |
| RISK-AG004 / contadores históricos | Código validado; produção por reconciliar | Executar runbook com backup, dry-run, revisão e autorização explícita |
| RISK-MIGRATIONS | CI validada; migração da Neon de destino pendente | Executar runbook de migração numa base nova e verificar controlos |
| RISK-PAY-001 / Stripe | Aberto | E2E em test mode com credenciais de teste |
| RISK-PAY-002 / MB WAY | Aberto | E2E em sandbox com credenciais do adquirente |
| Dependências HIGH | Acompanhar issue #41 | Rever advisories e plano de remediação; CI só bloqueia CRITICAL |

A reconciliação AG-004 e a migração da base de dados de destino são condições operacionais para comercialização, conforme `docs/audit/RISCOS.md` e respectivos runbooks.

## 10. Resposta a incidentes

Perante suspeita de acesso indevido, exposição de dados, manipulação de saldo, webhook inválido ou comprometimento de credenciais:

1. Suspender a operação afectada e impedir novas escritas potencialmente danosas, sem apagar evidência.
2. Preservar logs, IDs de pedidos/eventos, timestamps UTC, SHA de deployment e artefactos CI; não copiar segredos ou dados pessoais desnecessários para tickets.
3. Identificar tenants, utilizadores, recursos e intervalo temporal afectados.
4. Revogar sessões/refresh tokens e rodar credenciais comprometidas, de forma coordenada com a plataforma e os adquirentes.
5. Preservar backup/restore point antes de qualquer recuperação de dados.
6. Reconciliar ledger, pagamentos e auditoria antes de reactivar operações.
7. Registar causa-raiz, impacto, correcção, testes de regressão e decisão de retoma.
8. Para incidentes com dados pessoais, escalar imediatamente para o responsável pelo tratamento/encarregado de protecção de dados para avaliação das obrigações RGPD. Esta página não determina por si só se existe obrigação de notificação.

Não executar SQL correctivo manual, repetir operações financeiras ou restaurar backups sem plano aprovado e avaliação das escritas legítimas posteriores ao ponto de restauro.

## 11. Checklist antes de produção

- [ ] Confirmar deployment do SHA que contém as correcções de autorização e MFA.
- [ ] Executar testes cross-tenant negativos e positivos no ambiente de destino.
- [ ] Confirmar MFA e recuperação de conta para todos os papéis administrativos.
- [ ] Confirmar `JWT_SECRET`, `CSRF_SECRET`, cookies seguros e configuração de proxy.
- [ ] Verificar cobertura CSRF nas rotas mutáveis que usam cookies.
- [ ] Rever fail-open do rate limiter e definir mitigação aprovada.
- [ ] Rever artefacto completo de `npm audit`; não usar apenas o estado SUCCESS do gate.
- [ ] Executar Stripe test mode e MB WAY sandbox E2E.
- [ ] Confirmar assinaturas, idempotência e replay dos webhooks.
- [ ] Concluir migração e reconciliação AG-004 nos ambientes alvo com backups recuperáveis.
- [ ] Confirmar monitorização, retenção de logs, processo de incidente e responsáveis RGPD.
- [ ] Não activar pagamentos reais até todos os bloqueios operacionais aplicáveis estarem formalmente fechados.

## 12. Referências

- `src/lib/auth.ts`
- `src/lib/csrf.ts`
- `src/lib/rate-limit.ts`
- `src/lib/rbac/aldeia-scope.ts`
- `src/lib/rbac/checkPermission.ts`
- `src/lib/rbac/resolvePermissions.ts`
- `.github/workflows/security-audit.yml`
- `.env.example`
- `docs/audit/RISCOS.md`
- `docs/audit/MULTI-TENANT-MAP.md`
- `docs/audit/AG004-RUNBOOK.md`
- `docs/API.md`
- `docs/ARCHITECTURE.md`
