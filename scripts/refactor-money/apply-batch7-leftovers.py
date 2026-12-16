#!/usr/bin/env python3
from pathlib import Path

def sub(path, pairs):
    p = Path(path)
    if not p.exists():
        print("missing", path)
        return
    t = p.read_text()
    for a, b in pairs:
        t = t.replace(a, b)
    t = t.replace("valorPagoCentsCents", "valorPagoCents")
    t = t.replace("saldoCentsCents", "saldoCents")
    t = t.replace("precoCentsCents", "precoCents")
    p.write_text(t)
    print("ok", path)

sub("src/app/api/participacoes/[id]/claim-premio/route.ts", [
    ("select: { saldo: true }", "select: { saldoCents: true }"),
])
p = Path("src/app/api/participacoes/[id]/claim-premio/route.ts")
t = p.read_text()
t = t.replace("saldo: { increment", "saldoCents: { increment")
t = t.replace("saldo: { decrement", "saldoCents: { decrement")
t = t.replace(".saldo", ".saldoCents").replace("saldoCentsCents", "saldoCents")
p.write_text(t)

sub("src/app/api/rgpd/direito-esquecimento/route.ts", [
    ("select: { id: true, saldo: true, deletedAt: true }", "select: { id: true, saldoCents: true, deletedAt: true }"),
    ("select: { saldo: true }", "select: { saldoCents: true }"),
])
sub("src/app/api/rbac/user/[id]/route.ts", [("saldo: true,", "saldoCents: true,")])
sub("src/app/configuracoes/use-configuracoes.ts", [("saldo: true,", "saldoCents: true,")])
sub("src/app/api/aldeias/route.ts", [("_sum: { valorPago: true }", "_sum: { valorPagoCents: true }")])
sub("src/app/api/aldeias/[id]/route.ts", [("preco: true", "precoCents: true")])
sub("src/app/api/aldeia/[aldeiaId]/dashboard/route.ts", [("preco: true", "precoCents: true")])
sub("src/app/api/dashboard/vendedor/route.ts", [
    ("nome: true, preco: true", "nome: true, precoCents: true"),
    ("preco: true", "precoCents: true"),
    ("jogo.preco", "jogo.precoCents"),
])
sub("src/app/api/dashboard/stats/route.ts", [
    ("valorPago: true, createdAt: true", "valorPagoCents: true, createdAt: true"),
])
p = Path("src/app/api/dashboard/stats/route.ts")
if p.exists():
    t = p.read_text().replace(".valorPago", ".valorPagoCents").replace("valorPagoCentsCents", "valorPagoCents")
    p.write_text(t)
sub("src/app/api/users/perfil/route.ts", [("valorPago: true", "valorPagoCents: true")])
p = Path("src/app/api/users/perfil/route.ts")
if p.exists():
    t = p.read_text().replace(".valorPago", ".valorPagoCents").replace("valorPagoCentsCents", "valorPagoCents")
    p.write_text(t)
sub("src/app/api/users/vault-pin/route.ts", [
    ("select: { saldo: true }", "select: { saldoCents: true }"),
    ("vault: { select: { saldo: true } }", "vault: { select: { saldoCents: true } }"),
])
sub("src/app/api/analytics/dashboard/route.ts", [
    ("_sum: { valorPago: true }", "_sum: { valorPagoCents: true }"),
])
p = Path("src/app/api/analytics/dashboard/route.ts")
if p.exists():
    t = p.read_text().replace("._sum.valorPago", "._sum.valorPagoCents").replace("valorPagoCentsCents", "valorPagoCents")
    p.write_text(t)
print("leftovers done")
