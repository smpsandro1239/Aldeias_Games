# Operações — execução, manutenção e recuperação

> Runbook operacional factual baseado nos ficheiros de configuração e procedimentos existentes no repositório. Não confirma a configuração efectiva de Vercel/Neon, a existência de backups utilizáveis, nem autoriza tráfego comercial ou pagamentos reais.

## 1. Estado operacional

O projecto está em fase pré-comercial. A existência de workflows verdes ou de um deployment bem-sucedido não demonstra, por si só, que:
- a base de dados externa está preparada e é a pretendida;
- os secrets externos estão configurados correctamente;
- os pagamentos Stripe/MB WAY foram testados de ponta a ponta;
- os runbooks manuais foram executados;
- o responsável aprovou a abertura a utilizadores ou dinheiro real.

Os procedimentos que escrevem dados, substituem a Neon ou alteram variáveis de produção exigem autorização operacional explícita.

## 2. Componentes e responsabilidades

| Componente | Configuração observada | Responsabilidade operacional |
|---|---|---|
| Aplicação web/API | Next.js 16 App Router | Interface, Route Handlers e lógica de domínio |
| Hosting | Vercel | Build, deployment, variáveis de ambiente e Cron Jobs |
| Base de dados | PostgreSQL/Neon no deployment | Persistência transaccional |
| ORM | Prisma 6.19.3 | Acesso a dados e migrations |
| Pagamentos | Stripe e integração MB WAY configurável | Operações externas e webhooks |
| Monitorização | Sentry condicional | Recolha de erros quando DSN está configurado |
| CI | GitHub Actions | Lint, typecheck, testes, PostgreSQL, auditoria e deploy |

A arquitectura e os limites entre módulos estão descritos em [ARCHITECTURE.md](ARCHITECTURE.md). Os contratos HTTP estão em [API.md](API.md).

## 3. Deploy Vercel

### 3.1 Build configurado

O `vercel.json` declara:

```bash
node scripts/gen-postgres-schema.js &&
npx prisma@6.19.3 generate --schema=prisma/schema.postgres.prisma &&
rm -rf .next &&
next build
```

O build:
1. gera o schema PostgreSQL derivado a partir de `prisma/schema.prisma`;
2. gera o Prisma Client para PostgreSQL;
3. limpa a cache local `.next`;
4. executa o build Next.js.

O `package.json` fixa `prisma` e `@prisma/client` em 6.19.3. Não remover o pin nem introduzir Prisma 7 incidentalmente.

### 3.2 Pré-condições de release

Antes de considerar um release:
- confirmar o SHA exacto em `main`;
- confirmar que os workflows relevantes desse SHA terminaram em `SUCCESS`;
- confirmar que o build/deploy Vercel corresponde ao mesmo SHA;
- verificar que as variáveis de ambiente pertencem ao ambiente pretendido (Development, Preview ou Production);
- confirmar que `DATABASE_URL` aponta para a base aprovada;
- confirmar que `JWT_SECRET` é forte, válido e distinto entre ambientes;
- confirmar secrets de webhooks e credenciais dos fornecedores apenas quando a integração for activada;
- rever alterações de schema/migrations e o plano de recuperação;
- executar smoke tests autorizados no ambiente alvo.

Não colocar connection strings, tokens ou secrets em commits, documentação, logs ou artefactos.

### 3.3 Falha de build ou deploy

1. Identificar o SHA e o deployment exactos.
2. Consultar o log do build desde a primeira falha, não apenas a mensagem final.
3. Distinguir falha de build, falha de configuração, indisponibilidade da base de dados e cancelamento por concorrência.
4. Não apontar tráfego para um deployment que não passou as verificações aplicáveis.
5. Corrigir a causa, criar um commit focado e repetir a validação.
6. Registar SHA, URL/ID do deployment, workflow e conclusão.

O deploy automático não é uma aprovação de go-live.

## 4. Base de dados PostgreSQL e migrations

### 4.1 Modelo de schema

- `prisma/schema.prisma` é o schema versionado de origem e declara SQLite.
- `scripts/gen-postgres-schema.js` gera `prisma/schema.postgres.prisma` para PostgreSQL.
- As migrations activas estão em `prisma/migrations/`; o histórico antigo está arquivado em `prisma/migrations_archive/`.
- Prisma está fixado em 6.19.3.

O workflow CI aplica as migrations activas em PostgreSQL 16, compara a história com o schema derivado e valida seeds/ledger. Esta validação usa bases efémeras de CI; não consulta a Neon externa.

### 4.2 Aplicação de migrations

Para uma base PostgreSQL nova, o runbook existente documenta:

```bash
node scripts/gen-postgres-schema.js
npx prisma@6.19.3 migrate deploy --schema prisma/schema.postgres.prisma
```

A sequência activa esperada é:
1. `00000000_baseline`
2. `00000001_add_saldo_inicial`
3. `00000002_unique_saldo_inicial`

Seguir integralmente [MIGRATIONS-RUNBOOK.md](audit/MIGRATIONS-RUNBOOK.md). Não usar `prisma db pull` para substituir o schema de referência nem `prisma migrate resolve` para contornar falhas. Não executar `db push` contra a base de produção como substituto informal do procedimento de migrations.

**Nota de consistência documental:** `AGENTS.md` contém uma instrução histórica de `db push` para propagar alterações de schema à Neon, enquanto o runbook de migrations define uma estratégia baseada em migrations e proíbe contornar esse fluxo. Em operações de produção, seguir o runbook controlado de migrations e resolver formalmente a divergência antes de qualquer alteração de schema.

### 4.3 Verificação pós-migration

O runbook de migrations define verificações para:
- migrations concluídas e sem rollback em `_prisma_migrations`;
- 21 tipos enum e `TipoTransacao.saldo_inicial`;
- índices parciais de integridade;
- tabelas aplicacionais;
- seeds e ledger inicial;
- smoke tests de autenticação, isolamento multi-tenant, saldo e pagamentos em modo de teste.

Existe uma divergência documentada na consulta dos índices parciais: a auditoria enumera cinco e a política do ledger acrescenta o índice `transacoes_saldo_inicial_referencia_unique`. Validar os seis nomes e respectivas cláusulas `WHERE`; não aceitar a consulta actual do runbook como prova dos seis até ser corrigida.

## 5. Seeds e reconciliação do ledger

Scripts disponíveis:
- `npm run db:seed` — seed normal;
- `npm run db:seed:minimal` — seed mínimo;
- `npm run db:seed:full` — seed completo.

**Perigo:** `seed-full.ts` elimina dados de várias tabelas antes de criar fixtures. Só executar numa base descartável, isolada e identificada. Nunca executar contra produção ou uma base com dados a preservar.

Os seeds com utilizadores de saldo positivo devem criar a entrada `saldo_inicial` correspondente na mesma transacção. A CI PostgreSQL valida os três pontos de entrada e a reconciliação dos valores nas bases efémeras.

O reconciliador `scripts/reconcile-seed-ledger.ts` exige modo explícito (`--dry-run` ou `--apply`), `SEED_LEDGER_RECONCILE_ALLOW=1` e bloqueia `NODE_ENV=production`. Não usar `--apply` sem backup, revisão integral do relatório e autorização explícita. Consultar [SEED-LEDGER.md](audit/SEED-LEDGER.md).

## 6. Reconciliação AG-004 — totais históricos dos jogos

O procedimento AG-004 destina-se a execução manual e controlada contra a Neon de produção. O teste CI não lê nem altera a base externa.

Sequência obrigatória descrita em [AG004-RUNBOOK.md](audit/AG004-RUNBOOK.md):

1. Confirmar projecto/branch Neon correcto e ausência de operações concorrentes.
2. Criar e confirmar backup/restore point recuperável.
3. Executar `scripts/reconcile-game-totals.ts --dry-run`.
4. Guardar e rever integralmente o JSON, incluindo IDs, tipo, valores anteriores/posteriores e campo `corrigivel`.
5. Parar se os resultados não corresponderem exactamente ao padrão e às condições do runbook.
6. Só após revisão e autorização, executar `--apply`.
7. Repetir `--dry-run` e confirmar zero divergências corrigíveis.
8. Verificar os AuditLogs e totais directamente na base de dados.

O script não implementa `--rollback`. Não inventar esse argumento nem tentar corrigir manualmente por SQL. Em caso de anomalia, parar, preservar evidência e avaliar restore com o responsável.

## 7. Backups e recuperação

Antes de qualquer operação destrutiva ou escrita de reconciliação:
- criar um restore point/backup através do mecanismo Neon aprovado;
- confirmar que está concluído e recuperável;
- registar ID do projecto/branch, ID do restore point, hora UTC e retenção;
- quando autorizado, criar também um `pg_dump` em formato custom;
- guardar cópias fora do repositório, com permissões restritas;
- nunca guardar connection strings nos registos.

Depois de a nova base receber dados reais, não a apagar nem recriar como rollback. Usar o mecanismo de restore/PITR apropriado, avaliando perda de dados e consistência com pagamentos externos. A restauração pode reverter operações legítimas posteriores ao ponto escolhido.

Não existe um rollback automático de migrations no runbook. Não remover tabelas, enums ou índices manualmente para tentar reverter parcialmente uma migration.

## 8. Cron Jobs Vercel

O `vercel.json` declara os seguintes agendamentos:

| Endpoint | Agenda UTC | Finalidade indicada pelo caminho |
|---|---|---|
| `/api/euromilhoes/recorrentes` | Sexta-feira, 22:00 | Processamento de recorrências Euromilhões |
| `/api/rgpd/anonimizacao` | Segunda-feira, 03:00 | Anonimização RGPD |
| `/api/rgpd/purga` | Segunda-feira, 04:00 | Purga RGPD |
| `/api/rate-limits/cleanup` | Diariamente, 02:30 | Limpeza de registos de rate limit |
| `/api/cron/cleanup-tokens` | Diariamente, 02:00 | Limpeza de tokens |

A declaração em `vercel.json` prova a configuração versionada, não que os Cron Jobs estejam activos no projecto Vercel ou que cada execução tenha sido bem-sucedida. Confirmar no painel/logs Vercel:
- se os jobs estão provisionados no ambiente pretendido;
- resultado e duração das execuções;
- respostas HTTP e erros;
- autenticação/segredo exigidos pelo handler;
- efeitos e contagens esperados, sem expor dados pessoais.

Não invocar endpoints de manutenção manualmente sem ler primeiro o handler e confirmar a autorização e o impacto.

## 9. Configuração e segredos

A lista de variáveis de `.env.example` é ilustrativa e pode conter placeholders. Não significa que todas as integrações estão activas ou configuradas.

| Variável / grupo | Utilização |
|---|---|
| `DATABASE_URL` | Ligação à base de dados do ambiente |
| `JWT_SECRET` | Assinatura e validação de sessões |
| `CSRF_SECRET` | Assinatura CSRF; o código admite fallback para `JWT_SECRET` |
| `CRON_SECRET` | Protecção do endpoint de limpeza de tokens, conforme comentário do exemplo |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Integração Stripe |
| `MBWAY_API_KEY`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_API_URL`, `MBWAY_WEBHOOK_SECRET` | Integração MB WAY |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL` | URLs públicas da aplicação |
| `NEXT_PUBLIC_SENTRY_DSN` | Sentry, quando configurado |
| SMTP / SMS | Notificações, quando configuradas |
| Google / Apple OAuth | Autenticação externa, quando activada |

Regras:
- gerar segredos fortes e independentes por ambiente;
- não usar valores de exemplo;
- guardar secrets no gestor de segredos da plataforma;
- restringir permissões de leitura e rotação;
- rodar imediatamente qualquer segredo exposto;
- não imprimir env vars completas em logs ou outputs;
- validar configuração no ambiente correcto sem copiar valores secretos para tickets.

## 10. Headers e segurança HTTP

O `next.config.js` configura:
- `X-Content-Type-Options: nosniff`;
- `X-Frame-Options: DENY`;
- `X-XSS-Protection: 1; mode=block`;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- `Strict-Transport-Security` com max-age de dois anos, includeSubDomains e preload;
- `Permissions-Policy` que desactiva camera, microphone e geolocation.

O comentário de configuração indica que a CSP é tratada por `src/middleware.ts` com nonces por pedido. Confirmar os headers efectivamente emitidos no domínio e deployment alvo; configuração no repositório não prova comportamento de todos os ambientes, proxies ou respostas.

## 11. Pagamentos e webhooks

- Os testes com mocks não equivalem a E2E com os fornecedores.
- Stripe test mode e MB WAY sandbox continuam dependentes de credenciais e configuração externas.
- Não activar chaves live nem aceitar pagamentos reais sem aprovação operacional, validação contratual e smoke tests em ambiente de teste.
- Confirmar assinatura/origem de webhook, evento externo, lease fencing e idempotência financeira separada.
- Em caso de webhook preso em processamento, não alterar estados directamente nem repetir créditos. Consultar os registos, identificar o lease owner e seguir o procedimento de recuperação do domínio.
- Qualquer discrepância entre pagamento externo, operação interna, saldo e ledger deve bloquear novas tentativas de crédito até reconciliação.

Consultar [SECURITY.md](SECURITY.md), [API.md](API.md) e [RISCOS.md](audit/RISCOS.md).

## 12. Resposta a incidentes

Perante suspeita de exposição de dados, acesso cross-tenant, duplicação de crédito, perda de saldo, webhook inconsistente ou comprometimento de credenciais:

1. **Conter:** suspender a operação afectada através dos mecanismos autorizados; não fazer alterações destrutivas improvisadas.
2. **Preservar:** guardar SHA, IDs de workflows/deployments, timestamps UTC, request/correlation IDs e logs redigidos.
3. **Proteger dados:** não copiar PII, tokens, cookies ou secrets para issues públicas.
4. **Avaliar:** determinar tenant, recursos, operações financeiras e janela temporal afectados.
5. **Recuperar:** usar runbook específico e backup/restore aprovado; nunca executar SQL correctivo ad hoc.
6. **Validar:** repetir testes de isolamento, integridade e reconciliação no ambiente recuperado.
7. **Registar:** documentar causa, impacto, decisão, evidência, acções e risco residual.
8. **Escalar:** envolver o responsável operacional e, em incidentes de dados pessoais, o responsável pelo tratamento/encarregado aplicável para avaliação das obrigações legais.

Não declarar incidente resolvido apenas porque a aplicação voltou a responder.

## 13. Checklist de release operacional

- [ ] SHA e diff revistos.
- [ ] Workflows CI relevantes do SHA em `SUCCESS`.
- [ ] Security Audit e findings HIGH/MODERATE revistos (SUCCESS não significa zero vulnerabilidades).
- [ ] Deployment Vercel corresponde ao SHA validado.
- [ ] Variáveis/secrets verificados sem os expor.
- [ ] Base PostgreSQL e migrations confirmadas no ambiente correcto.
- [ ] Backups e restore testados/confirmados conforme o risco da alteração.
- [ ] Smoke tests de login, MFA, isolamento tenant, carteira e ledger concluídos.
- [ ] Stripe/MB WAY testados em sandbox, se aplicável.
- [ ] Cron Jobs e monitorização verificados.
- [ ] Riscos residuais aceites pelo responsável.
- [ ] Aprovação explícita para o nível de tráfego pretendido.

## 14. Referências

- [README](../README.md)
- [Arquitectura](ARCHITECTURE.md)
- [API](API.md)
- [Base de dados](DATABASE.md)
- [Segurança](SECURITY.md)
- [Contribuição](../CONTRIBUTING.md)
- [Runbook de migrations](audit/MIGRATIONS-RUNBOOK.md)
- [Runbook AG-004](audit/AG004-RUNBOOK.md)
- [Ledger dos seeds](audit/SEED-LEDGER.md)
- [Riscos conhecidos](audit/RISCOS.md)
- [Mapa multi-tenant](audit/MULTI-TENANT-MAP.md)
