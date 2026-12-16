# F4-S1 — Carteira + Carregamentos — PASS

Data de fecho: 11/12/2026  
SHA final: `610d368f87dfd3506d9289da0e868163fa552015`  
Run de prova: [48788548952](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48788548952)

## Matriz de cobertura

| Cenário | Estática | Runtime | Estado |
|---|---|---|---|
| S1.1 — Confirmação | SIM | SIM | COBERTO |
| S1.2 — Repetição | SIM | SIM | COBERTO |
| S1.3 — Concorrência | SIM | SIM | COBERTO |
| S1.4 — Cancelamento vs confirmação | SIM | SIM (4/4) | COBERTO |
| S1.5 — Reconciliação | SIM | SIM | COBERTO |

## Ficheiros de prova

- `src/__tests__/integration/postgres/carregamento-atomicity.test.ts` — S1.1, S1.2 e S1.3.
- `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` — isolamento e confirmação Super Admin (S1.1).
- `src/__tests__/integration/postgres/carregamento-cancellation.test.ts` — S1.4 a/b/c/d, quatro testes independentes.
- `src/__tests__/integration/postgres/carregamento-reconciliation.test.ts` — S1.5.

## Evidência CI

No run `48788548952`, com SHA `610d368f87dfd3506d9289da0e868163fa552015`:

- `postgres-mfa`: SUCCESS; os passos atomicity, cancellation e reconciliation concluíram com sucesso.
- `ci`: SUCCESS; typecheck, unit tests, build e Playwright E2E concluíram com sucesso.
- `lint`: SUCCESS.
- `Wallet cents batch tests`: SUCCESS.
- `migration-validation`: SUCCESS.

Todos os jobs do run terminaram com conclusão SUCCESS.

## Limitações residuais

- S1.5 utiliza a convenção A: `Transacao.valorCents` contém o sinal do movimento (+crédito, -débito).
- A prova runtime dos cinco cenários foi executada no SHA final do run: `610d368f87dfd3506d9289da0e868163fa552015`. O baseline funcional anterior estava em `0b8b5d59da4cdaa95c4976eaecf848b97ceb5a71`; os testes S1.4/S1.5 e a configuração CI foram adicionados na série subsequente.
- Este fecho cobre F4-S1 (carteira e carregamentos). Não constitui validação dos fluxos Stripe ou MB WAY.

## Decisão

**F4-S1 FECHADO — PASS (5/5).**

F4-S2 (Stripe) permanece fora do âmbito desta verificação e só pode avançar mediante autorização específica.
