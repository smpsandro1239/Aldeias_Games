#!/usr/bin/env python3
from pathlib import Path

progress = '''

---

## FASE FINANCEIRA COMPLETA — 07/12/2026

**Estado:** FASE FINANCEIRA COMPLETA em 07/12/2026

**Relatório de fecho:** [docs/audit/PHASE-FINANCEIRA-COMPLETA.md](docs/audit/PHASE-FINANCEIRA-COMPLETA.md)

**HEAD código cents:** https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd

### Resumo técnico
- 22 campos monetários Float → Int cents
- 0 writes saldo float em src/app
- Testes unit/integration migrados para *Cents
- Idempotência: posOperation, Idempotency-Key, Stripe
- Tag: v0.9.0-financial-ready

### Acções operacionais pendentes (Sandro)
1. AG004-RUNBOOK em Neon prod
2. MIGRATIONS-RUNBOOK Neon limpa + migrate deploy + seeds
3. SEED-LEDGER em Neon prod
4. Secrets: STRIPE_SECRET_KEY, MBWAY_*
5. RGPD-001 prod (admin A → participação B → 403)
6. Assinatura matriz RGPD
7. Smoke E2E pré-comercial (10€ → 2€ → cancel → 10€)
'''

todo = '''

---

## Pós-FASE FINANCEIRA (07/12/2026)

### Concluído pelo agente
- [x] Migration 00000003 float → cents
- [x] Batch 1–7 código produção
- [x] Fase 2 ledger writes
- [x] Fase 4 testes *Cents
- [x] Invariant tests participacao cents
- [x] Relatório PHASE-FINANCEIRA-COMPLETA.md

### Operacional — Sandro
- [ ] AG004-RUNBOOK Neon prod
- [ ] MIGRATIONS-RUNBOOK Neon limpa + deploy + seeds
- [ ] SEED-LEDGER Neon prod
- [ ] GitHub Secrets: STRIPE_SECRET_KEY (test), MBWAY_*
- [ ] RGPD-001 validação prod
- [ ] Assinar matriz conformidade RGPD
- [ ] Smoke E2E prod pré-comercial (10€→2€→cancel→10€)
- [ ] Issues #31 / #32 quando secrets disponíveis
'''

riscos = '''

---

## RISK-MONEY-FLOAT — RESOLVIDO (07/12/2026)

**Estado:** RESOLVIDO via refactor integer cents (1bc-5).

**Evidência:** [PHASE-FINANCEIRA-COMPLETA.md](./PHASE-FINANCEIRA-COMPLETA.md)
**HEAD:** https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd

Todos os writes de saldo/valor em produção usam `*Cents` (Int). Fronteira API devolve euros com `fromCents`.

### ISSUE AG-004
**Estado:** runbook pronto; **execução em Neon produção ainda pendente** (Sandro).
Não bloqueia o fecho de código; bloqueia go-live comercial até migração/seed prod.
'''

for path, block in [
    ("PROGRESS.md", progress),
    ("TODO.md", todo),
    ("docs/audit/RISCOS.md", riscos),
]:
    p = Path(path)
    t = p.read_text() if p.exists() else ""
    if "FASE FINANCEIRA COMPLETA — 07/12/2026" in t or "RISK-MONEY-FLOAT — RESOLVIDO" in t:
        print("already", path)
        continue
    p.write_text(t.rstrip() + "\n" + block)
    print("updated", path)
print("closure docs apply done")
