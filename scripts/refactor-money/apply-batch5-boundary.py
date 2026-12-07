#!/usr/bin/env python3
from pathlib import Path

p = Path("src/app/api/cofre/reconciliacao/route.ts")
t = p.read_text()
t = t.replace("toCents(a.vault.saldoCents)", "a.vault.saldoCents")
t = t.replace("toCents(vault.saldoCents)", "vault.saldoCents")
t = t.replace("toCents(totalLevantamentosPendentesGeral)", "totalLevantamentosPendentesGeral")
t = t.replace("toCents(totalLevantamentosPendentes)", "totalLevantamentosPendentes")
t = t.replace("toCents(saldoVaultGeral)", "saldoVaultGeral")
p.write_text(t)
print("reconciliacao ok")

p = Path("src/app/api/cofre/resumo/route.ts")
t = p.read_text()
old = """    const distribuicaoDinheiro = {
      cofre: vault?.saldoCents || 0,
      cashboxes: totalCashboxSaldo,
      porRole: cashboxPorRole,
      total: (vault?.saldoCents || 0) + totalCashboxSaldo,
    };"""
new = """    const distribuicaoDinheiro = {
      cofre: fromCents(vault?.saldoCents || 0),
      cashboxes: fromCents(totalCashboxSaldo),
      porRole: Object.fromEntries(Object.entries(cashboxPorRole).map(([k, v]) => [k, fromCents(v as number)])),
      total: fromCents((vault?.saldoCents || 0) + totalCashboxSaldo),
    };"""
if old in t:
    t = t.replace(old, new, 1)
t = t.replace("saldo: cb.saldoCents,", "saldo: fromCents(cb.saldoCents),")
t = t.replace("saldoCofre: vault?.saldoCents || 0,", "saldoCofre: fromCents(vault?.saldoCents || 0),")
t = t.replace("totalCashbox: totalCashboxSaldo,", "totalCashbox: fromCents(totalCashboxSaldo),")
p.write_text(t)
print("resumo ok")
