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
| P1-1 | Migrar valores monetários de `Float` → cêntimos inteiros (ou Decimal fixo) | 🟡 Planeado | Helpers em `src/lib/money.ts`; schema ainda Float |
| P1-2 | Implementar ledger compensatório (após P0-6) | 🟡 Spec pronta | Manter refund em HTTP 409 até critérios de aceitação |
| P1-3 | Compromisso de sorteio **antes** da primeira venda | 🟡 Aberto | Hoje o commit é no fecho; não prova seed pré-vendas |
| P1-4 | Validação de rentabilidade no backend | ✅ Feito (parcial) | Raspadinha + Poio via `@/lib/rentabilidade` + gate 50%; rifa/tombola sem gate |
| P1-5 | Unificar `preco` / `custoQuadrado` e stock vs números ocupados | 🟡 Aberto | Eliminar divergências |
| P1-6 | Seeds de servidor cifradas em repouso (KMS) | 🟡 Avaliar | Antes de comercialização |

---

## P2 — Qualidade de produto e ops

| ID | Item | Estado | Notas |
|----|------|--------|-------|
| P2-1 | Notificações server-side (email/WhatsApp) | 🟡 Aberto | Hoje muito client-side |
| P2-2 | QR real de verificação na confirmação de rifa | 🟡 Aberto | Placeholder actual |
| P2-3 | Página pública de transparência por evento/jogo | 🟡 Aberto | |
| P2-4 | Job de reconciliação diária + alertas | 🟡 Aberto | Após ledger mínimo |
| P2-5 | Unificar bibliotecas de audit | 🟡 Aberto | |
| P2-6 | Arquivar relatórios históricos em `docs/archive/` | 🟡 Aberto | |
| P2-7 | Remediação DOMPurify + plano Prisma 7 | 🟡 Aberto | |
| P2-8 | Matriz browsers POS offline | 🟡 Aberto | |

---

## P3 — Crescimento (após P0 estável)

- Planos SaaS e billing de aldeias
- Onboarding guiado por role
- Analytics de angariação
- Templates de eventos/jogos
- PWA / mobile polish
- Conformidade legal documentada

---

## Sprint actual (05/12/2026)

### Objectivo
Guia de trabalho claro + melhorias de código seguras (sem credenciais externas nem decisões financeiras bloqueadas).

### Tarefas

- [x] Criar `DEV_ROADMAP.md`
- [x] Extrair `@/lib/rentabilidade` (fonte única para API + testes)
- [x] Alinhar `game-logic.test.ts` com a fórmula real de lucro líquido
- [x] Usar `incumpreLucroMinimo` em `POST /api/jogos`
- [x] Actualizar `ANALISE_JOGOS.md` (remover afirmação obsoleta sobre Poio)
- [ ] Documentar proposta técnica mínima para P1-3 (commit pré-venda)
- [ ] Inventário `preco` vs `custoQuadrado` nos fluxos de participação (P1-5)

### Commits desta sprint
- `docs: roadmap de desenvolvimento prioritizado para guia de trabalho`
- `refactor: extrair calcularRentabilidade partilhado e alinhar testes com backend`
- `docs: actualizar ANALISE_JOGOS e DEV_ROADMAP após extracção de rentabilidade`

### Fora de âmbito nesta sprint
- Schema monetário / refunds / webhooks de pagamento
- Deploy e runbooks de produção
- Stripe/MB WAY sandbox

---

## Próximo passo sugerido

1. **Tu (Sandro):** P0-1 a P0-5 quando tiveres credenciais e acesso Neon — são bloqueadores externos.
2. **Código (agente):** P1-3 proposta + P1-5 inventário de preço/stock, ou o item que indicares.

---

## Referências rápidas

| Documento | Uso |
|-----------|-----|
| `docs/audit/RISCOS.md` | Riscos abertos |
| `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` | Spec do ledger |
| `docs/audit/MIGRATIONS-RUNBOOK.md` | Neon nova |
| `docs/audit/AG004-RUNBOOK.md` | Contadores históricos |
| `AGENTS.md` | Regras deploy / agentes |
| `TODO.md` | Histórico detalhado (legado) |
| `src/lib/rentabilidade.ts` | Cálculo de margem de jogos |
| `src/lib/money.ts` | Helpers cêntimos (preparação P1-1) |
