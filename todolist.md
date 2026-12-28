# 📋 TODO List - Aldeias Games

## Legenda
- 🔴 **P1** - Crítico (corrigir imediatamente)
- 🟠 **P2** - Alto (corrigir esta semana)
- 🟡 **P3** - Médio (corrigir este mês)
- 🟢 **P4** - Baixo (melhoria)
- ✅ **Feito** - Completado
- ⏳ **Em Progresso** - Em desenvolvimento

---

## 🎯 Fase 1: Correções Críticas

### 🔴 Bug Fixes - Prioridade 1

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 1.1 | [FIX] Corrigir race condition no stock de participações | ✅ FEITO | Transação atómica necessária |
| 1.2 | [FIX] Corrigir cashback aplicado a user errado (vendas anónima) | ✅ FEITO | Verificar se user existe antes de aplicar |
| 1.3 | [FIX] Substituir prompt() nativo por modal customizado | ✅ FEITO | Admin dashboard convert prize |
| 1.4 | [FIX] Substituir confirm() nativo por ConfirmModal | ✅ FEITO | Váriaslocalizações |
| 1.5 | [FIX] Validar números ocupados no Poio da Vaca | ✅ FEITO | cliente-dashboard |
| 1.6 | [FIX] Validar números ocupados nas Rifas | ✅ FEITO | number-selector-modal |

### 🟠 Segurança - Prioridade 2

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 1.7 | [FIX] Fortalecer validação de telefone (regex) | ✅ FEITO | lib/validations.ts |
| 1.8 | [FIX] Aumentar mínimo de password para 8+ chars | ✅ FEITO | lib/validations.ts |

---

## 💳 Fase 2: Sistema de Pagamentos

### 🟠 Stripe Integration

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 2.1 | [IMPL] Criar Stripe checkout session | ✅ FEITO | Redirect para Stripe |
| 2.2 | [IMPL] Processar webhook Stripe | ✅ FEITO | Confirmar pagamento |
| 2.3 | [IMPL] Implementar refunds | ✅ FEITO | Via API admin |
| 2.5 | [IMPL] Enviar pedido MBWay | ⏳ PARCIAL | Hooks criam participação antes da cobrança; a API persiste referência interna antes do fornecedor e exige eco exacto da referência. Falta validar contrato real e callback concorrente end-to-end |
| 2.6 | [IMPL] Verificar estado do pagamento | ✅ FEITO | Polling endpoint |
| 2.7 | [IMPL] Callback MB WAY | ⏳ PARCIAL | HMAC, fencing, claim e associação por referência interna implementados; falta teste end-to-end com webhook antes da resposta e validação com adquirente real |

### 🟡 Sistema de Subscrições

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 2.8 | [IMPL] Billing Portal Stripe | ✅ FEITO | Gestão de planos + API |
| 2.9 | [IMPL] Upgrade/Downgrade de planos | ✅ FEITO | UI + API + Stripe |

---

## 🎨 Fase 3: UX/UI Improvements

### 🟡 Loading & Empty States

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 3.1 | [IMPL] Adicionar loading states aos botões | ✅ FEITO | isPending nos formulários |
| 3.2 | [IMPL] Adicionar empty states aos dashboards | ✅ FEITO | Mensagens personalizadas |
| 3.3 | [IMPL] Skeleton loading para tabelas | ✅ FEITO | componente skeleton.tsx criado |

### 🟡 Form Validation

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 3.4 | [IMPL] Validação inline nos formulários | ✅ FEITO | Mostrar erro abaixo do campo |
| 3.5 | [IMPL] Tooltips de ajuda nos formulários | ✅ FEITO | Helper text |

---

## 📊 Fase 4: Analytics & Relatórios

### 🟡 Dashboard com Dados Reais

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 4.1 | [FIX] Gráficos com dados reais da BD | ✅ FEITO | Remover dados fake |
| 4.3 | [IMPL] Filtros de data | ✅ FEITO | Por período |

### 🟢 Exportação

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 4.4 | [IMPL] Exportar participantes para PDF (UI) | ✅ FEITO | export.ts criado |
| 4.5 | [IMPL] Exportar participantes para Excel (UI) | ✅ FEITO | export.ts criado |

---

## 👥 Fase 5: Sistema de Utilizadores

### 🟢 Perfil de Utilizador

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 5.1 | [IMPL] Página de perfil completa | ✅ FEITO | Editar dados + estatísticas |
| 5.2 | [IMPL] Alterar password | ✅ FEITO | UI em `/perfil` + API com validação, rate limit e renovação de sessão (28/12/2026) |
| 5.3 | [IMPL] Configurar notificações | ✅ FEITO | Email/SMS preferences |
| 5.6 | [IMPL] Alterar email em dois passos | ✅ FEITO | UI em `/perfil` + `/confirmar-email`; APIs `change-request`/`confirm` com password, token SHA-256 30 min, confirmação no novo endereço, notificação no atual, rate limit e revogação de refresh tokens (28/12/2026) |
| 5.7 | [IMPL] Reenviar verificação de email | ✅ FEITO | `POST /api/auth/resend-verification` (1/5 min, token 30 min, AuditLog); badge/Reenviar em `/perfil` e página `/auth/verify-email` (28/12/2026) |
| 5.8 | [IMPL] Consentimentos RGPD versionados | ✅ FEITO | `GET`/`POST /api/consentimentos` com upsert `(userId, tipo)` e AuditLog; toggles em `/dados-pessoais`; migration idempotente (28/12/2026) |

### 🟢 Autenticação

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 5.4 | [IMPL] Password reset por email | ✅ FEITO | Token por email |
| 5.5 | [IMPL] 2FA (opcional) | ✅ FEITO | TOTP |

---

## 💰 Fase 6: Sistema de Vendas

### 🟢 POS & Vendas

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 6.1 | [IMPL] POS Offline (localStorage) | ✅ FEITO | Vendas sem internet |
| 6.2 | [IMPL] Sincronização automática | ✅ FEITO | Quando online |
| 6.3 | [IMPL] QR Code para pagamento | ✅ FEITO | QRCode component existente |
| 6.4 | [IMPL] Comprovativo PDF (receipt) | ✅ FEITO | exportBilhetePDF em export.ts |

### 🟢 Vendedores

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 6.5 | [IMPL] Sistema de comissões | ✅ FEITO | % por venda + API |
| 6.6 | [IMPL] Dashboard de comissões | ✅ FEITO | Ver earnings |
| 6.7 | [IMPL]绩效考核 | ✅ FEITO | Bónus por meta |

---

## 🏷️ Fase 7: Funcionalidades Extras

### 🟢 Landing Pages

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 7.1 | [IMPL] Landing page por aldeia (completa) | ✅ FEITO | /aldeia/[slug] criado |
| 7.2 | [IMPL] Links de partilha para redes | ✅ FEITO | Gerar link único |
| 7.3 | [IMPL] QR Code por evento | ✅ FEITO | Para scanning |

### 🟢 Outras

| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 7.4 | [IMPL] Multi-idioma (EN/ES) | ✅ FEITO | i18n com PT/EN/ES |
| 7.5 | [IMPL] Backup/Restore DB | ✅ FEITO | Manual |

---

## 🧪 Fase 8: Testes de Roles

### 🟠 Testes Funcionais
| # | Tarefa | Estado | Notas |
|---|--------|--------|-------|
| 8.1 | [TEST] Testar funcionalidades do Super Admin | ✅ FEITO | Dashboard, Aldeias, Users |
| 8.2 | [TEST] Testar funcionalidades do Aldeia Admin | ✅ FEITO | Eventos, Jogos, Vendedores |
| 8.3 | [TEST] Testar funcionalidades do Vendedor | ✅ FEITO | POS, Histórico, Comissões |
| 8.4 | [TEST] Testar funcionalidades do Jogador | ✅ FEITO | Jogar, Carteira, Histórico |
| 8.5 | [TEST] Validar restrições de acesso (RBAC) | ✅ FEITO | Cross-role access check |
| 8.6 | [TEST] Documentar bugs encontrados em TEST_PLAN.md | ✅ FEITO | Relatório de erros |

---

## 📋 Resumo de Progresso

```
FASE 1 - Bug Fixes:      ██████████ 100% (8/8)
FASE 2 - Pagamentos:     ██████████ 100% (10/10)
FASE 3 - UX/UI:          ██████████ 100% (7/7)
FASE 4 - Analytics:      ██████████ 100% (5/5)
FASE 5 - Utilizadores:   ██████████ 100% (5/5)
FASE 6 - Vendas:         ██████████ 100% (7/7)
FASE 7 - Extras:         ██████████ 100% (6/6)
FASE 8 - Role Testing:   ██████████ 100% (6/6)

TOTAL: ██████████ 100%
```

---

*Última actualização: 03/04/2026*  
*Projeto: Aldeias Games v3.14.0 - 92% completo*

---

## 🏗️ Fase 7: Refatorar monólitos restantes

| # | Ficheiro | Linhas | Estratégia | Estado |
|---|----------|--------|-----------|--------|
| 7.1 | create-evento-modal.tsx | 833 | Extrair passos (evento + jogos) para componentes; lógica de recorrência para hook | ✅ FEITO (323) |
| 7.2 | vendedor-dashboard.tsx | 733 | Extrair widgets: cabeçalho com estatísticas, quick actions, tabs content | ✅ FEITO (257) |
| 7.3 | RbacUserTable.tsx | 613 | Extrair colunas, filtros, modais de edição de roles/permissões | ✅ FEITO (188) |

## 🧪 Fase 8: Cobertura de testes (real-DB + E2E)

| # | Teste | Prioridade | Estado |
|---|-------|-----------|--------|
| 8.1 | Euromilhões: grelhas, bloqueio antes do sorteio, processRecorrentes cron | Alta | ✅ FEITO (14) |
| 8.2 | Cashbox/Vendedor: depósito, levantamento, histórico, reconciliação | Alta | ✅ FEITO (2) |
| 8.3 | Vault PIN: setup, verificação, rate-limit | Média | ✅ FEITO (4) |
| 8.4 | Pending Changes: aprovação/rejeição (IBAN, titular) | Média | ✅ FEITO (4) |
| 8.5 | Webhook replay: reprocessamento failed/processing | Baixa | ✅ FEITO (4) |
| 8.6 | Verificar público: página /verificar com hash | Baixa | ✅ FEITO (4) |

> **Bug encontrado na Fase 8.6 (corrigido)**: `raspadinha.ts` usava dois `new Date().toISOString()` independentes para o hash (`timestamp`) e para `dadosParticipacao.generatedAt` — milissegundos de diferença faziam a verificação pública (`/verificar-publico`, `/prova`, `/verificar`) rejeitar participações autênticas. Agora `generatedAt` reutiliza `timestamp`.

> **Nota**: Fase 8 total = 382 testes / 31 ficheiros (suite completa passa).

## 🏛️ Fase 9: RGPD e Compliance

| # | Tarefa | Estado |
|---|--------|--------|
| 9.1 | Anonimização automática (cron 365 dias) nomeCliente/telefoneCliente/emailCliente | ✅ FEITO (`src/lib/rgpd.ts` + `/api/rgpd/anonimizacao`, idempotente, AuditLog) |
| 9.2 | Política de retenção + doc docs/DPA.md | ✅ FEITO |
| 9.3 | Purga automática de dados anonimizados (cron) | ✅ FEITO (`/api/rgpd/purga`: webhooks completed >365d + notificações lidas >180d) |

> **Fase 9**: 385 testes / 32 ficheiros (suite completa passa; typecheck limpo).

## 🏗️ Fase 10: Infraestrutura e P3

| # | Tarefa | Estado |
|---|--------|--------|
| 10.1 | Migrar logoBase64/imagemBase64 para Vercel Blob; remover campos do schema | 🟡 PARCIAL — `saveImage`/`deleteImage` em `src/lib/storage.ts` suportam Vercel Blob (`@vercel/blob`, token `BLOB_READ_WRITE_TOKEN`) com fallback local; campos do schema **mantidos** (remoção requer coordenação com produção — fazer em tarefa própria com data-migration) |
| 10.2 | Backup real para storage externo (Blob/S3) com restore | ⏳ |
| 10.3 | SAF-T PT (exportação fiscal) | ✅ FEITO (`src/lib/saf-t.ts` + `GET /api/admin/saf-t` + 3 testes real-DB) |
| 10.4 | OpenAPI formal com zod-to-openapi (109 endpoints) | ✅ FEITO — via `scripts/gen-openapi.ts` (`npm run gen:openapi`): enumera os route handlers reais e gera `docs/openapi.yaml` com 127 paths (métodos inferidos dos exports) |
| 10.5 | Sentry server-side (instrument.ts + alerts) | ✅ FEITO (`src/instrument.ts` guarded por DSN + `captureException` no webhook Stripe; client já existia em `sentry-init.tsx`) |

## 🔒 Pendente (depois das fases)

| # | Tarefa | Estado |
|---|--------|--------|
| P1 | Resolver vulnerabilidades npm audit (5 moderate, 7 high, 1 critical) | ✅ FEITO — `npm audit fix` + nodemailer@9; **0 vulnerabilidades** |
| P2 | Recorrência mensal: unificar cálculo entre POST, cron e pré-visualização; corrigir overflow de datas 30/31 e cobrir com testes | ✅ FEITO — `computeFirstRecurrenceDate` e `addRecurrence` partilhados; POST e cron migrados; testes de fim de mês adicionados (17/11/2026) |

*Última actualização: 17/11/2026*


## Actualização de segurança MB WAY — 18/11/2026

- Os itens 2.5 e 2.7 ficam explicitamente **parciais**: a existência do cliente API e do webhook não prova um fluxo de pagamento completo.
- Commit `8006d4af1316c41742ad46cffc830c5a06b16209`: o endpoint recusa cobranças de jogo sem `participacaoId` interno e combinações ambíguas antes de contactar o fornecedor.
- Commit `336dbb1ada163e12bd9ad6572d6a1af6c84af578`: testes adicionados para impedir estas cobranças sem associação.
- Próximo trabalho: migrar todos os callsites MB WAY para uma intenção persistida antes da chamada externa, com tratamento de falha/cancelamento e callback antecipado.
- Validação automática ainda pendente; não considerar a integração MB WAY concluída.
