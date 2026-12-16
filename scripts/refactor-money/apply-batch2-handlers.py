#!/usr/bin/env python3
"""Apply batch-2 cents fixes to participacoes post-handler and get-handler."""
from pathlib import Path

def fix_post():
    p = Path("src/app/api/participacoes/post-handler.ts")
    t = p.read_text()
    if "precoEfetivoCents" in t and "saldoCents: { gte: valorTotalCents }" in t:
        print("post-handler already patched")
        return
    old = """    const precoEfetivo = isPoio
      ? (jogo.custoQuadrado || jogo.preco)
      : jogo.preco;
    const valorTotal = jogo.tipo === 'euromilhoes'
      ? (Array.isArray(numerosArr) ? numerosArr.length : 1) * jogo.preco
      : precoEfetivo * quantidade;

    if (data.metodoPagamento === 'saldo') {
      if (((user as any).saldo || 0) < valorTotal) {
        return NextResponse.json(
          { error: 'Saldo insuficiente na carteira' },
          { status: 400 }
        );
      }
    }"""
    new = """    // precoCents / custoQuadradoCents já estão em cêntimos (schema 1bc-4)
    const precoEfetivoCents = isPoio
      ? (jogo.custoQuadradoCents ?? jogo.precoCents)
      : jogo.precoCents;
    const valorTotalCents = jogo.tipo === 'euromilhoes'
      ? (Array.isArray(numerosArr) ? numerosArr.length : 1) * jogo.precoCents
      : precoEfetivoCents * quantidade;
    const valorTotal = fromCents(valorTotalCents); // fronteira API / respostas

    if (data.metodoPagamento === 'saldo') {
      if (((user as any).saldoCents || 0) < valorTotalCents) {
        return NextResponse.json(
          { error: 'Saldo insuficiente na carteira' },
          { status: 400 }
        );
      }
    }"""
    if old not in t:
        raise SystemExit("post block1 pattern missing — file may already be partially patched")
    t = t.replace(old, new, 1)
    t = t.replace("            valorPagoCents: toCents(precoEfetivo),", "            valorPagoCents: precoEfetivoCents,", 1)
    t = t.replace("const cashbackValor = fromCents(mulCents(toCents(valorTotal), cashbackPercent));", "const cashbackCents = mulCents(valorTotalCents, cashbackPercent);")
    t = t.replace("where: { id: effectiveUser.id, saldo: { gte: valorTotal } }", "where: { id: effectiveUser.id, saldoCents: { gte: valorTotalCents } }")
    t = t.replace("data: { saldo: { decrement: valorTotal } }", "data: { saldoCents: { decrement: valorTotalCents } }")
    t = t.replace("valor: -valorTotal,", "valorCents: -valorTotalCents,")
    t = t.replace("data: { saldo: { increment: cashbackValor } }", "data: { saldoCents: { increment: cashbackCents } }")
    t = t.replace("valor: cashbackValor,", "valorCents: cashbackCents,")
    t = t.replace("create: { userId: effectiveUser.id, saldo: valorTotal }", "create: { userId: effectiveUser.id, saldoCents: valorTotalCents }")
    t = t.replace("update: { saldo: { increment: valorTotal } }", "update: { saldoCents: { increment: valorTotalCents } }")
    t = t.replace("valor: valorTotal,", "valorCents: valorTotalCents,")
    t = t.replace("preco: true, configuracao: true", "precoCents: true, configuracao: true")
    t = t.replace("stockAtual: true, preco: true, tipo: true", "stockAtual: true, precoCents: true, custoQuadradoCents: true, tipo: true")
    p.write_text(t)
    assert "precoEfetivoCents" in t
    assert "saldoCents: { gte: valorTotalCents }" in t
    print("post-handler patched", len(t))

def fix_get():
    p = Path("src/app/api/participacoes/get-handler.ts")
    t = p.read_text()
    t = t.replace("preco: true,", "precoCents: true,", 1)
    t = t.replace("valorDinheiroAlternative: true,", "valorDinheiroAlternativeCents: true,", 1)
    old = """          const safe = sanitizeScratchParticipation(participacao);
          return { ...safe, valorPago: fromCents(safe.valorPagoCents) };"""
    new = """          const safe = sanitizeScratchParticipation(participacao) as any;
          const jogo = safe.jogo
            ? {
                ...safe.jogo,
                preco: fromCents(safe.jogo.precoCents ?? 0),
                premios: Array.isArray(safe.jogo.premios)
                  ? safe.jogo.premios.map((pr: any) => ({
                      ...pr,
                      valorDinheiroAlternative: fromCents(pr.valorDinheiroAlternativeCents ?? 0),
                    }))
                  : safe.jogo.premios,
              }
            : safe.jogo;
          return {
            ...safe,
            valorPago: fromCents(safe.valorPagoCents),
            jogo,
          };"""
    if old in t:
        t = t.replace(old, new, 1)
        print("get-handler response mapped")
    p.write_text(t)
    print("get-handler done", len(t))

if __name__ == "__main__":
    fix_post()
    fix_get()
