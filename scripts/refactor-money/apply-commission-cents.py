#!/usr/bin/env python3
from pathlib import Path

p = Path("src/app/api/admin/vendedores/route.ts")
t = p.read_text()
t = t.replace(
    "if (venda.tipo !== 'pagamento_jogo' || venda.valor >= 0 || !venda.userId || !venda.user || venda.user.role !== 'vendedor') {",
    "if (venda.tipo !== 'pagamento_jogo' || venda.valorCents >= 0 || !venda.userId || !venda.user || venda.user.role !== 'vendedor') {",
)
old = """    const baseComissao = Math.abs(venda.valor);
    if (!Number.isFinite(baseComissao) || baseComissao <= 0 || !hasExactCents(baseComissao)) {
      return NextResponse.json({ error: 'Valor base da comissão inválido; requer reconciliação' }, { status: 409 });
    }
    const valorComissao = fromCents(mulCents(toCents(baseComissao), percentual / 100));
    if (!Number.isFinite(valorComissao) || valorComissao <= 0) {
      return NextResponse.json({ error: 'O valor da comissão calculada é inválido' }, { status: 400 });
    }"""
new = """    const baseComissaoCents = Math.abs(venda.valorCents);
    if (!Number.isSafeInteger(baseComissaoCents) || baseComissaoCents <= 0) {
      return NextResponse.json({ error: 'Valor base da comissão inválido; requer reconciliação' }, { status: 409 });
    }
    const valorComissaoCents = mulCents(baseComissaoCents, percentual / 100);
    if (!Number.isSafeInteger(valorComissaoCents) || valorComissaoCents <= 0) {
      return NextResponse.json({ error: 'O valor da comissão calculada é inválido' }, { status: 400 });
    }
    const baseComissao = fromCents(baseComissaoCents);
    const valorComissao = fromCents(valorComissaoCents);"""
if old not in t:
    if "baseComissaoCents" not in t:
        raise SystemExit("commission block not found")
else:
    t = t.replace(old, new)
t = t.replace("data: { comissaoTotal: { increment: valorComissao } },", "data: { comissaoTotalCents: { increment: valorComissaoCents } },")
t = t.replace("          valor: valorComissao,\n          tipo: 'comissao',", "          valorCents: valorComissaoCents,\n          tipo: 'comissao',")
t = t.replace("comissaoTotal: true,", "comissaoTotalCents: true,")
t = t.replace("const total = v.comissaoTotal ?? 0;", "const total = v.comissaoTotalCents ?? 0;")
p.write_text(t)
print("route ok")

p = Path("src/__tests__/unit/vendor-commission-idempotency.test.ts")
t = p.read_text()
t = t.replace("valor: -20", "valorCents: -2000")
t = t.replace("valor: 2", "valorCents: 200")
t = t.replace("comissaoTotal: { increment: 2 }", "comissaoTotalCents: { increment: 200 }")
t = t.replace("valor: true", "valorCents: true")
# fractional case -> non-negative sale
old_test = '''  it("rejeita ledger base com fracção de cêntimo antes de calcular comissão", async () => {
    mocks.sourceTransactionFindUnique.mockResolvedValue({
      id: "payment-1",
      tipo: "pagamento_jogo",
      valor: -20.001,
      userId: "seller-1",
      user: {
        id: "seller-1",
        role: "vendedor",
        aldeiaId: "aldeia-1",
        comissaoAtiva: true,
        comissaoPercentual: 10,
      },
    });

    const response = await PATCH(request({ vendaId: "payment-1" }));

    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.vendorUpdate).not.toHaveBeenCalled();
    expect(mocks.commissionTransactionCreate).not.toHaveBeenCalled();
  });'''
# after partial replace valor might already be valorCents
import re
t = re.sub(
    r'it\("rejeita ledger base com fracção de cêntimo[\s\S]*?commissionTransactionCreate\)\.not\.toHaveBeenCalled\(\);\n  \}\);',
    '''it("rejeita venda com valorCents não negativo antes de calcular comissão", async () => {
    mocks.sourceTransactionFindUnique.mockResolvedValue({
      id: "payment-1",
      tipo: "pagamento_jogo",
      valorCents: 2000,
      userId: "seller-1",
      user: {
        id: "seller-1",
        role: "vendedor",
        aldeiaId: "aldeia-1",
        comissaoAtiva: true,
        comissaoPercentual: 10,
      },
    });

    const response = await PATCH(request({ vendaId: "payment-1" }));

    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.vendorUpdate).not.toHaveBeenCalled();
    expect(mocks.commissionTransactionCreate).not.toHaveBeenCalled();
  });''',
    t,
    count=1,
)
p.write_text(t)
print("test ok")
