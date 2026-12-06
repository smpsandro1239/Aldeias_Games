# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 09:40 WET  
> Estado: **pré-comercial** — POST /api/participacoes partido até restauro do post-handler

---

## URGENTE

`src/app/api/participacoes/post-handler.ts` está com placeholder (22 bytes).

**Restauro (no clone local):**

```bash
curl -sL "https://raw.githubusercontent.com/smpsandro1239/Aldeias_Games/ad16578fdcfc47b0f6dba2575ebb650b03d70460/src/app/api/participacoes/post-handler.ts" \
  -o src/app/api/participacoes/post-handler.ts
git add src/app/api/participacoes/post-handler.ts
git commit -m "fix(participacoes): restaurar post-handler completo"
git push origin main
```

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD, ledger | 🔴 |

## P1 / P2

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟡 rotas migradas; post-handler cashback pendente restauro |
| CI | Lint/typecheck/unit | ✅ em 185d0e9; revalidar após restauro |

## Feito (sessões recentes)

- `tryToCents` no webhook MB WAY (CI fix)
- Comissão dashboard vendedor em cêntimos
- convert-prize comparação em cêntimos
- get-handler + route thin OK
