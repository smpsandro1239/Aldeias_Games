# VISTORIA-JOGOS — F6 Isolamento multi-tenant

**Data:** 13/12/2026  
**Branch:** `main`  
**Âmbito:** vistoria vertical de isolamento dos quatro jogos.

## Matriz de resultados

| Jogo | PASS | FAIL | BLOCKED-EXT | P1 aberto |
|---|---:|---:|---:|---|
| Poio da Vaca | 9 | 0 | 0 | — |
| Rifa/Tombola | 9 | 0 | 0 | — |
| Raspadinha | 8 | 1 | 0 | #64 — timeout Prisma com stock=1 |
| Euromilhões | 0 | 0 | 9 | — (#63, BLOCKED-EXTERNAL) |
| **TOTAL** | **26/36** | **1** | **9** | **#64** |

**Validação final:** CI run `49131937170` (Playwright job `151136840768`) executou V-R.1–V-R.9: V-R.1–V-R.4 PASS, V-R.5 SKIPPED por #64, V-R.6–V-R.9 PASS. Resultado global Playwright: 310 passed; 1 falha V-E.1 por ausência de resultado oficial datado; 8 cenários Euromilhões não executados devido à dependência externa e ao modo serial. Para a matriz de vistoria, Euromilhões mantém 9/9 BLOCKED-EXTERNAL conforme classificação F4/#63. A falha operacional do job CI é exclusivamente a dependência externa do provider, não um FAIL de isolamento.

## Diagnóstico V-R.5

**Hipótese confirmada: H3 — falha de base de dados/transacção mascarada como HTTP 500.**

Log do servidor no Playwright:
```
PrismaClientKnownRequestError
Invalid prisma.jogo.findUnique() invocation
Transaction API error: Transaction already closed: A query cannot be executed on an expired transaction.
The timeout for this transaction was 5000 ms, however 5015 ms passed since the start of the transaction.
```

A query identificada é `tx.jogo.findUnique()` em `src/app/api/participacoes/_lib/raspadinha.ts`, dentro de `validateInTransaction`; é invocada no bloco transaccional de `src/app/api/participacoes/post-handler.ts`. O limite interactivo Prisma é 5 segundos. O log não mostra violação de FK ou unique.

- V-R.3 usa stock 10, prémio único «Prémio Vistoria», percentagem 100%.
- V-R.5 usa stock 1, o mesmo prémio único, percentagem 100%.
- `buildRaspadinhaPool` produz 10 entradas para stock 10 e 1 entrada para stock 1. Não há divisão por zero nem pool vazio neste caso.
- O 500 ocorre na primeira compra, antes de se testar a segunda compra/stock esgotado.

**Classificação:** P1-DB, issue [#64](https://github.com/smpsandro1239/Aldeias_Games/issues/64). Não corrigir código de produção nesta fase. V-R.5 fica skipped/known issue no teste E2E, preservando a falha real no registo e permitindo que V-R.6–V-R.9 sejam executados.

## Euromilhões

9/9 cenários BLOCKED-EXTERNAL por indisponibilidade de resultado oficial datado durante CI. Issue [#63](https://github.com/smpsandro1239/Aldeias_Games/issues/63). Não classificar como falha de isolamento.

## Declaração F6

O isolamento estrito foi provado nos jogos Poio da Vaca e Rifa/Tombola (18/18). Na Raspadinha, V-R.1–V-R.4 passaram; V-R.5 está bloqueado por um P1-DB conhecido (#64), e V-R.6–V-R.9 só ficam confirmados após o CI de fecho. Euromilhões mantém 9 BLOCKED-EXTERNAL (#63), com a evidência indirecta documentada em F4. Não foi observado FAIL de isolamento cross-tenant nos cenários executados.

**F6:** FECHO DOCUMENTAL CONDICIONADO À VALIDAÇÃO FINAL DOS CENÁRIOS V-R.6–V-R.9 E AO CI DO COMMIT DE FECHO.  
**Próximo passo operacional após validação:** Sandro assume a execução operacional; não iniciar nova fase de testes.
