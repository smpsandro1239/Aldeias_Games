# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #2)  
> Estado: **pré-comercial** — comercialização bloqueada nos P0

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD deploy, decisões ledger | 🔴 |

---

## P1 / P2 — Código autónomo

| ID | Item | Estado |
|----|------|--------|
| P1-3 | Pre-commit na criação | ✅ |
| P1-4 | Rentabilidade backend | ✅ |
| P1-5 | Preço efectivo Poio | ✅ parcial |
| P1-1 | Float → cêntimos | 🟡 helpers only |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real | ✅ |
| P2-2b | Página `/verificar` com `id` + `hash` | ✅ |
| P2-2c | URL de prova relativa ao domínio (não hardcode errado) | ✅ |

---

## Commits recentes (autonomous)

1. Roadmap + rentabilidade partilhada  
2. Pre-commit, pricing, constantes  
3. QR confirmação + testes  
4. `/verificar` por id+hash; `ProvaJogoModal` URL dinâmica  

---

## Ainda útil no código (sem ti)

- Usar `game-constants` nos hooks de jogos (rifa/euro)
- Aplicar `getPrecoEfetivo` explicitamente em `participacoes/route` (já há lógica equivalente)
- Remediação DOMPurify non-major  
- Arquivar `RELATORIO_*` antigos  

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões de ledger/refunds, cifragem KMS.
