#!/usr/bin/env python3
"""Fix stripe typo, convert-prize, mbway webhook + pagamentos/mbway to cents."""
from pathlib import Path
import re

def fix_stripe():
    p = Path('src/app/api/pagamentos/stripe/route.ts')
    t = p.read_text()
    t = t.replace('valorPagoCentsCents', 'valorPagoCents')
    t = t.replace(
        "valor: topupCents / 100,\n                  tipo: 'carregamento_saldo',",
        "valorCents: topupCents,\n                  tipo: 'carregamento_saldo',",
    )
    t = t.replace(
        "valor: topupCents / 100,\n                tipo: 'carregamento_saldo',",
        "valorCents: topupCents,\n                tipo: 'carregamento_saldo',",
    )
    assert 'valorPagoCentsCents' not in t
    assert 'PLACEHOLDER' not in t
    p.write_text(t)
    print('stripe OK')

def fix_convert_prize():
    p = Path('src/app/api/admin/convert-prize/route.ts')
    t = p.read_text()
    if 'saldoCents' in t:
        print('convert-prize already')
        return
    t = t.replace(
        "import { hasExactCents, toCents } from '@/lib/money';",
        "import { fromCents, hasExactCents, toCents } from '@/lib/money';",
    )
    old = """      const updatedUser = await tx.user.update({
        where: { id: userIdToCredit },
        data: { saldo: { increment: valor } },
        select: { saldo: true },
      });
      const transacao = await tx.transacao.create({
        data: {
          valor,
          tipo: 'premio_dinheiro',
          descricao: `Conversão de prémio: ${participacao.jogo.nome}`,
          referencia: participacaoId,
          userId: userIdToCredit,
        },
      });"""
    new = """      const valorCents = toCents(valor);
      const updatedUser = await tx.user.update({
        where: { id: userIdToCredit },
        data: { saldoCents: { increment: valorCents } },
        select: { saldoCents: true },
      });
      const transacao = await tx.transacao.create({
        data: {
          valorCents,
          tipo: 'premio_dinheiro',
          descricao: `Conversão de prémio: ${participacao.jogo.nome}`,
          referencia: participacaoId,
          userId: userIdToCredit,
        },
      });"""
    if old not in t:
        raise SystemExit('convert-prize pattern missing')
    t = t.replace(old, new, 1)
    t = t.replace('novoSaldo: result.updatedUser.saldo,', 'novoSaldo: fromCents(result.updatedUser.saldoCents),')
    p.write_text(t)
    print('convert-prize OK')

def fix_mbway_webhook():
    p = Path('src/app/api/mbway/webhook/route.ts')
    t = p.read_text()
    if 'valorPagoCents: true' in t and 'saldoCents' in t and 'valorPago: true' not in t:
        print('mbway webhook already')
        return
    t = t.replace('valorPago: true', 'valorPagoCents: true')
    t = t.replace('participacao.valorPago', 'participacao.valorPagoCents')
    t = re.sub(r'tryToCents\(participacao\.valorPagoCents\)', 'participacao.valorPagoCents', t)
    t = t.replace('paymentLedger.valor', 'paymentLedger.valorCents')
    t = re.sub(r'tryToCents\(Math\.abs\(paymentLedger\.valorCents\)\)', 'Math.abs(paymentLedger.valorCents)', t)
    t = t.replace("select: { id: true, valor: true }", "select: { id: true, valorCents: true }")
    t = t.replace("select: { valor: true }", "select: { valorCents: true }")
    t = t.replace('data: { saldo: { increment: fromCents(valorCarregamentoCents) } }',
                  'data: { saldoCents: { increment: valorCarregamentoCents } }')
    t = t.replace('data: { saldo: { increment:', 'data: { saldoCents: { increment:')
    t = t.replace('valor: -participacao.valorPagoCents,', 'valorCents: -participacao.valorPagoCents,')
    t = t.replace(
        'const cashbackValor = fromCents(mulCents(toCents(participacao.valorPagoCents), 0.05));',
        'const cashbackCents = mulCents(participacao.valorPagoCents, 0.05);',
    )
    t = t.replace(
        'const cashbackValor = fromCents(mulCents(toCents(participacao.valorPago), 0.05));',
        'const cashbackCents = mulCents(participacao.valorPagoCents, 0.05);',
    )
    t = t.replace('if (cashbackValor > 0)', 'if (cashbackCents > 0)')
    t = t.replace('saldo: { increment: cashbackValor }', 'saldoCents: { increment: cashbackCents }')
    t = t.replace('valor: cashbackValor,', 'valorCents: cashbackCents,')
    t = t.replace('tryToCents(c.valor)', 'c.valorCents')
    t = t.replace('carregamento?.valor', 'carregamento?.valorCents')
    t = t.replace('participacao?.valorPago ??', 'participacao?.valorPagoCents ??')
    t = t.replace(
        'totalAngariado: { increment: participacao.valorPagoCents }',
        'totalAngariado: { increment: fromCents(participacao.valorPagoCents) }',
    )
    assert 'valorPago: true' not in t
    assert re.search(r'valorPago(?!Cents)', t) is None
    p.write_text(t)
    print('mbway webhook OK')

def fix_pagamentos_mbway():
    p = Path('src/app/api/pagamentos/mbway/route.ts')
    t = p.read_text()
    t = t.replace('valorPago: true', 'valorPagoCents: true')
    t = t.replace('pending.valorPago', 'pending.valorPagoCents')
    t = t.replace('participacao.valorPago', 'participacao.valorPagoCents')
    t = t.replace('if (!amountMatches(pending.valorPagoCents, valor))',
                  'if (toCents(valor) !== pending.valorPagoCents)')
    t = t.replace('if (!amountMatches(participacao.valorPagoCents, valor))',
                  'if (toCents(valor) !== participacao.valorPagoCents)')
    if 'amountMatches(' not in t and "from '@/lib/payment-amount'" in t:
        t = t.replace("import { amountMatches } from '@/lib/payment-amount';\n", '')
    assert re.search(r'valorPago(?!Cents)', t) is None
    p.write_text(t)
    print('pagamentos/mbway OK')

if __name__ == '__main__':
    fix_stripe()
    fix_convert_prize()
    fix_mbway_webhook()
    fix_pagamentos_mbway()
