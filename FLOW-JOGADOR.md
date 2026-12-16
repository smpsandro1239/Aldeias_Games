# FLOW-JOGADOR — Fecho da Fase 1

**Data:** 09/12/2026  
**Branch:** `main`  
**HEAD de prova:** [`27061c734792d53088ef31b5973a14bb835d4009`](https://github.com/smpsandro1239/Aldeias_Games/commit/27061c734792d53088ef31b5973a14bb835d4009)  
**CI:** [Run #48249619894](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48249619894) — `success`

## Resumo executivo
- 6 fluxos auditados; 5 PASS completos; 1 BLOCKED (Stripe, sem secret).
- 0 GAPs e 0 FAILs nos fluxos testáveis.
- CI integral verde no SHA indicado.

## Fluxos
### A2a — Carregar saldo (crédito admin): PASS
6/6 asserts.

### A2b — Carregar saldo (Stripe): BLOCKED
Motivo: `STRIPE_SECRET_KEY` ausente no ambiente de teste. Configurar o secret e reexecutar a prova Stripe; não classificar como falha funcional.

### A3-A8 — Poio completo: PASS
13 asserts PASS.

### A4 — Rifa: PASS
11/11 asserts PASS.

### A5 — Raspadinha: PASS
4/4 cenários PASS, incluindo bloqueio de reclamação com pagamento não concluído.

### A6 — Euromilhões: PASS
4/4 describes PASS em `src/__tests__/integration/euromilhoes-a6.test.ts`:
- A6.1 — criação com 5,00 € e 5,50 €; BD guarda 500 e 550 cêntimos.
- A6.2 — compra de 200 cêntimos; saldo 1800.
- A6.3 — fecho e sorteio simulado; crédito de 500 cêntimos, ledger único e notificação 5,00 €.
- A6.4 — admin B recebe 403 ao fechar e sortear grelha da Aldeia A.

A fronteira POST converte euros para cêntimos; o sorteio usa directamente os cêntimos armazenados, sem segunda conversão. O invariant de dupla conversão foi reforçado.

## Multi-tenant
Os cenários cross-tenant dos fluxos testáveis foram aprovados. A6 verifica explicitamente 403 para admin B em fecho e sorteio da grelha A. Consultar os testes e runs de cada fluxo para a evidência detalhada; este resumo não substitui a matriz completa de autorização.

## Financeiro
Nos fluxos testáveis foram verificados saldos em cêntimos e os movimentos correspondentes no Ledger/transacções. A6: saldo 1800 → 2300, transacção `premio_dinheiro` de 500 cêntimos, notificação formatada em 5,00 €.

## CI consolidada
[Run #48249619894](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48249619894), commit `27061c7`:
- Typecheck: PASS
- Vitest: 659 passed, 4 skipped
- Playwright: 193 passed (5,9 min)
- Build: PASS
- Wallet cents batch: PASS
- Migration validation PostgreSQL 16: PASS
- Lint: PASS
- PostgreSQL MFA: PASS

## Próximo
Fase 2 — Aldeia Admin (26 passos), plano em `AUTO-PROMPT-022.md`.
