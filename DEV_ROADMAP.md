# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026  
> Estado do produto: **pré-comercial / beta técnico**  
> Comercialização: **bloqueada** até fecho dos riscos P0

Este documento é o **guia de trabalho activo**. Substitui a dispersão de TODOs históricos como ponto de entrada. Detalhes de auditoria continuam em `docs/audit/` e no `TODO.md` legado.

---

## Princípios

1. **Fail-closed** em dinheiro e multi-tenant: na dúvida, bloquear.
2. **Evidência antes de declarar feito**: CI verde + testes + (quando aplicável) sandbox/runbook.
3. **Não inventar saldos históricos**: reconciliação sem backfill especulativo.
4. **Um bloco de cada vez**: fechar P0 antes de features de crescimento.

---

## P0 — Bloqueadores de comercialização

| ID | Item | Estado | Responsável | Notas |
|----|------|--------|-------------|-------|
| P0-1 | Stripe sandbox ponta-a-ponta | 🔴 Pendente externo | Sandro + credenciais | Pagamento → webhook → ledger → reconciliação |
| P0-2 | MB WAY sandbox ponta-a-ponta | 🔴 Pendente externo | Sandro + contrato | Idem; confirmar callbacks e referências |
| P0-3 | Runbook migrations em Neon **nova** | 🔴 Pendente ops | Sandro | `docs/audit/MIGRATIONS-RUNBOOK.md` |
| P0-4 | Runbook AG-004 em produção (dry-run → apply) | 🔴 Pendente ops | Sandro | `docs/audit/AG004-RUNBOOK.md` |
| P0-5 | Confirmar deploy da correcção RGPD-001 + teste controlado | 🔴 Pendente ops | Sandro | CI não prova deploy |
| P0-6 | Decisões de ledger (plano de contas, cashback gasto, chargeback, precisão) | 🔴 Bloqueado | Sandro + financeiro | Spec em `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` |

**Critério de saída P0:** todos os itens acima com evidência (runs, screenshots, logs) registada em `docs/audit/`.

---

## P1 — Integridade financeira e fairness

| ID | Item | Estado | Notas |
|----|------|--------|-------|
| P1-1 | Migrar valores monetários de `Float` → cêntimos inteiros (ou Decimal fixo) | 🟡 Planeado | Mudança de schema + fronteiras de conversão; não misturar com refunds |
| P1-2 | Implementar ledger compensatório (após P0-6) | 🟡 Spec pronta | Manter refund em HTTP 409 até critérios de aceitação |
| P1-3 | Compromisso de sorteio **antes** da primeira venda | 🟡 Aberto | Hoje o commit é no fecho; não prova seed pré-vendas |
| P1-4 | Validação de rentabilidade no backend para todos os tipos relevantes | ✅ Parcial | Raspadinha + Poio já bloqueiam <50%; confirmar rifa/tombola e testes |
| P1-5 | Unificar `preco` / `custoQuadrado` e stock vs números ocupados | 🟡 Aberto | Eliminar divergências |
| P1-6 | Seeds de servidor cifradas em repouso (KMS) | 🟡 Avaliar | Antes de comercialização |

---

## P2 — Qualidade de produto e ops

| ID | Item | Estado | Notas |
|----|------|--------|-------|
| P2-1 | Notificações server-side (email/WhatsApp) | 🟡 Aberto | Hoje muito client-side (`wa.me` / `mailto`) |
| P2-2 | QR real de verificação na confirmação de rifa | 🟡 Aberto | Placeholder actual |
| P2-3 | Página pública de transparência por evento/jogo | 🟡 Aberto | Alinhado com posicionamento do produto |
| P2-4 | Job de reconciliação diária + alertas | 🟡 Aberto | Após ledger mínimo |
| P2-5 | Unificar bibliotecas de audit (`audit` / `auditLog` / `audit-log`) | 🟡 Aberto | Dívida técnica |
| P2-6 | Arquivar relatórios históricos (`RELATORIO_*`, etc.) em `docs/archive/` | 🟡 Aberto | Reduzir ruído na raiz |
| P2-7 | Remediação DOMPurify (non-major) + plano Prisma 7 | 🟡 Aberto | Security audit HIGH |
| P2-8 | Matriz browsers POS offline / fallback IndexedDB | 🟡 Aberto | Web Locks falha em alguns browsers |

---

## P3 — Crescimento (após P0 estável)

- Planos SaaS e billing de aldeias (modelo `Plano` já existe)
- Onboarding guiado por role
- Analytics de angariação e conversão
- Templates de eventos/jogos
- PWA / mobile polish
- Conformidade legal documentada (rifas, fiscalidade, RGPD)

---

## Sprint actual (05/12/2026)

### Objectivo da sprint
Criar guia de trabalho claro e atacar melhorias de código **seguras** que não dependem de credenciais externas nem de decisões financeiras em aberto.

### Tarefas desta sprint

- [x] Criar `DEV_ROADMAP.md` (este ficheiro)
- [ ] Actualizar `ANALISE_JOGOS.md` — rentabilidade Poio já validada no backend
- [ ] Confirmar e reforçar testes de rentabilidade (raspadinha + poio)
- [ ] Documentar gap P1-3 (commit pré-venda) com proposta técnica mínima
- [ ] Inventário rápido: endpoints de criação de jogo e campos de preço/stock
- [ ] (Opcional) Extrair constantes hardcoded de limites de jogos se for baixo risco

### Fora de âmbito nesta sprint
- Alterações a saldos, schema monetário, refunds, webhooks de pagamento
- Deploy / runbooks de produção (requerem Sandro)
- Stripe/MB WAY sandbox (credenciais)

---

## Como trabalhar com este roadmap

1. Escolher **um** item P0/P1 por sessão de trabalho.
2. Implementar + testes + commit em pt-PT (`type: descrição`).
3. Actualizar o estado neste ficheiro no mesmo PR/commit quando fizer sentido.
4. Não marcar P0 como feito sem evidência em `docs/audit/` ou link para run.

---

## Referências rápidas

| Documento | Uso |
|-----------|-----|
| `docs/audit/RISCOS.md` | Riscos abertos e critérios de fecho |
| `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` | Spec do ledger |
| `docs/audit/MIGRATIONS-RUNBOOK.md` | Neon nova |
| `docs/audit/AG004-RUNBOOK.md` | Contadores históricos |
| `AGENTS.md` | Regras para agentes / deploy Vercel |
| `TODO.md` | Histórico detalhado de auditorias (legado) |
| `ANALISE_JOGOS.md` | Análise das modalidades |
