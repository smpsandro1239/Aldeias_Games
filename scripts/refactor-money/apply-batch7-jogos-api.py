#!/usr/bin/env python3
"""Batch 7: jogos API precoCents writes + fromCents response boundary."""
from pathlib import Path

# --- jogos/route.ts ---
p = Path("src/app/api/jogos/route.ts")
t = p.read_text()
if "fromCents" not in t or "toCents" not in t:
    if "import { hasExactCents } from '@/lib/money'" in t:
        t = t.replace(
            "import { hasExactCents } from '@/lib/money'",
            "import { fromCents, hasExactCents, toCents } from '@/lib/money'",
        )
    elif "from '@/lib/money'" not in t:
        lines = t.splitlines(keepends=True)
        idx = 0
        for i, l in enumerate(lines):
            if l.startswith("import "):
                idx = i + 1
        lines.insert(idx, "import { fromCents, hasExactCents, toCents } from '@/lib/money';\n")
        t = "".join(lines)

old_map = """    const jogosComConfig = jogos.map((jogo: (typeof jogos)[number]) => {
      const raw = typeof jogo.configuracao === 'string'
        ? (() => { try { return JSON.parse(jogo.configuracao); } catch { return {}; } })()
        : jogo.configuracao;
      const { probabilidadeVitoria, odds, pool, ...safeConfig } = (raw as Record<string, unknown>) || {};
      // seedSorteio permanece secreto at\xe9 ao reveal; hashSorteio \xe9 p\xfablico (compromisso).
      const { seedSorteio: _seedSorteio, ...jogoPublico } = jogo;
      return { ...jogoPublico, configuracao: safeConfig };
    });"""
# Use simpler replacements if exact match fails
if "preco: fromCents" not in t:
    t = t.replace(
        "const { seedSorteio: _seedSorteio, ...jogoPublico } = jogo;\n      return { ...jogoPublico, configuracao: safeConfig };",
        "const { seedSorteio: _seedSorteio, precoCents, custoQuadradoCents, ...rest } = jogo as typeof jogo & { precoCents?: number; custoQuadradoCents?: number | null };\n      return {\n        ...rest,\n        preco: fromCents(precoCents ?? 0),\n        custoQuadrado: custoQuadradoCents != null ? fromCents(custoQuadradoCents) : null,\n        configuracao: safeConfig,\n      };",
    )

t = t.replace(
    "configuracao: JSON.stringify(configData),\n      preco,\n      stockInicial:",
    "configuracao: JSON.stringify(configData),\n      precoCents: toCents(preco),\n      stockInicial:",
)
t = t.replace("custoQuadrado,", "custoQuadradoCents: custoQuadrado != null ? toCents(custoQuadrado) : null,")
t = t.replace("valorCompraVaca: data.valorCompraVaca,", "valorCompraVacaCents: data.valorCompraVaca != null ? toCents(data.valorCompraVaca) : null,")
t = t.replace("custoPremioDinheiro: data.custoPremioDinheiro,", "custoPremioDinheiroCents: data.custoPremioDinheiro != null ? toCents(data.custoPremioDinheiro) : null,")
t = t.replace("valorPremioVaca: data.valorPremioVaca,", "valorPremioVacaCents: data.valorPremioVaca != null ? toCents(data.valorPremioVaca) : null,")
t = t.replace(
    "valorDinheiroAlternative: p.valorDinheiroAlternative",
    "valorDinheiroAlternativeCents: p.valorDinheiroAlternative != null ? toCents(p.valorDinheiroAlternative) : null",
)
p.write_text(t)
print("jogos/route")

# --- jogos/[id]/route.ts ---
p = Path("src/app/api/jogos/[id]/route.ts")
t = p.read_text()
if "from '@/lib/money'" not in t:
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents, toCents } from '@/lib/money';\n")
    t = "".join(lines)
t = t.replace("preco: jogo.preco", "preco: fromCents(jogo.precoCents)")
t = t.replace("preco: updated.preco", "preco: fromCents(updated.precoCents)")
t = t.replace("jogo.preco !== updated.preco", "jogo.precoCents !== updated.precoCents")
t = t.replace("preco: data.preco", "precoCents: toCents(data.preco)")
p.write_text(t)
print("jogos/[id]")

# --- recorrentes ---
p = Path("src/app/api/jogos/recorrentes/route.ts")
t = p.read_text()
t = t.replace("preco: tipoJogo === 'rifa' ? 2 : 3,", "precoCents: tipoJogo === 'rifa' ? 200 : 300,")
t = t.replace("preco: jogo.preco,", "preco: fromCents(jogo.precoCents),")
if "fromCents" in t and "from '@/lib/money'" not in t:
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents } from '@/lib/money';\n")
    t = "".join(lines)
p.write_text(t)
print("recorrentes")

# --- prova ---
p = Path("src/app/api/participacoes/[id]/prova/route.ts")
t = p.read_text()
t = t.replace("preco: true", "precoCents: true")
if "fromCents" not in t:
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents } from '@/lib/money';\n")
    t = "".join(lines)
t = t.replace("jogo.preco", "fromCents(jogo.precoCents)")
p.write_text(t)
print("prova")
print("batch7 jogos api done")
