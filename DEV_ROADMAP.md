# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous)  
> Estado do produto: **pré-comercial / beta técnico**  
> Comercialização: **bloqueada** até fecho dos riscos P0

---

## Princípios

1. **Fail-closed** em dinheiro e multi-tenant.
2. **Evidência antes de declarar feito**.
3. **Não inventar saldos históricos**.
4. **Um bloco de cada vez** nos P0; código autónomo em P1/P2 quando seguro.

---

## P0 — Bloqueadores (requerem Sandro)

| ID | Item | Estado |
|----|------|--------|
| P0-1 | Stripe sandbox E2E | 🔴 Externo |
| P0-2 | MB WAY sandbox E2E | 🔴 Externo |
| P0-3 | Migrations Neon nova | 🔴 Ops |
| P0-4 | AG-004 produção | 🔴 Ops |
| P0-5 | Deploy RGPD + teste controlado | 🔴 Ops |
| P0-6 | Decisões ledger | 🔴 Bloqueado |

---

## P1 — Integridade

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟡 Helpers em `money.ts`; schema ainda Float |
| P1-2 | Ledger compensatório | 🟡 Spec pronta; aguarda P0-6 |
| P1-3 | Compromisso **antes** da 1ª venda | ✅ **Feito** — pre-commit na criação (`sorteio-commit.ts` + `POST /api/jogos`); fecho não regenera seed |
| P1-4 | Rentabilidade backend | ✅ Raspadinha + Poio (`rentabilidade.ts`) |
| P1-5 | Unificar preco / custoQuadrado | ✅ **Parcial** — `game-pricing.ts` + sync na criação + apostas; participações já tinham lógica equivalente |
| P1-6 | Seeds cifradas (KMS) | 🟡 Avaliar |

---

## P2 — Produto / ops

| ID | Item | Estado |
|----|------|--------|
| P2-1 | Notificações server-side | 🟡 Aberto |
| P2-2 | QR real de verificação | ✅ **Feito** — `QRCodeSVG` + link `/verificar?id=&hash=` |
| P2-3 | Página transparência | 🟡 Aberto |
| P2-4…P2-8 | Restantes | 🟡 Abertos |

---

## Sessão autonomous 05/12/2026 — entregas

### Código
- `src/lib/rentabilidade.ts` — cálculo partilhado + gate 50%
- `src/lib/game-pricing.ts` — `getPrecoEfetivo` / `syncPoioPrecoFields`
- `src/lib/game-constants.ts` — limites de jogos
- `src/lib/sorteio-commit.ts` — pre-commit pré-venda
- `POST /api/jogos` — pre-commit + sync preço Poio
- `PATCH /api/sorteios` — fecho sem regenerar seed se já há pre-commit
- `POST /api/apostas` — preço via `getPrecoEfetivo`
- Modal confirmação — QR real (`qrcode.react`)
- Testes: `game-logic.test.ts`, `game-pricing-commit.test.ts`

### Docs
- `DEV_ROADMAP.md`, `ANALISE_JOGOS.md` actualizados

### Ainda depende de ti
- Credenciais Stripe/MB WAY e runbooks Neon/produção
- Decisões de plano de contas / refunds
- Confirmar CI verde no HEAD após estes pushes

---

## Como verificar localmente

```bash
npm ci
npm test -- src/__tests__/unit/game-logic.test.ts src/__tests__/unit/game-pricing-commit.test.ts
npm run typecheck
```

Criar rifa/poio em modo `app` e confirmar que a resposta de criação inclui `hashSorteio` (sem `seedSorteio`).

---

## Referências

| Ficheiro | Uso |
|----------|-----|
| `docs/audit/RISCOS.md` | Riscos abertos |
| `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` | Ledger |
| `src/lib/sorteio-commit.ts` | Pre-commit |
| `src/lib/money.ts` | Cêntimos (preparação P1-1) |
