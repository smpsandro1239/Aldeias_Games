# Jornada integral da plataforma — PostgreSQL 16

**Data:** 2026-12-19  
**Repositório:** `smpsandro1239/Aldeias_Games`  
**Ficheiro:** `src/__tests__/integration/postgres/full-journey.test.ts`  
**Execução PostgreSQL:** CI run `50500098550`, job `postgres-mfa` ID `155821396035`  
**SHA do código testado:** `68a27901af7848f9a2814d9f0678b79a441f239a`

## Sumário executivo

O teste foi executado em PostgreSQL 16 efémero no GitHub Actions. Resultado Vitest real:

```
✓ src/__tests__/integration/postgres/full-journey.test.ts
Test Files  1 passed (1)
Tests       6 passed | 4 skipped (10)
Duration    611ms
```

**Resultado:** 6/10 fases verificadas, 4 fases explicitamente SKIP/GAP. Isto não é uma jornada integral concluída 10/10. O CI confirma que as verificações implementadas passam e que os passos não executados estão identificados.

## Resultado por fase

| Fase | Âmbito | Resultado | Evidência / limite |
|---|---|---|---|
| 1 | Bootstrap: aldeia, admin, vendedor e 3 jogadores | PASS | Criação PostgreSQL e verificação de associação ao tenant. |
| 2 | Pedido de carregamento + aprovação + saldo | SKIP | O fluxo integrado requer OTP/autorização operacional. A atomicidade tem cobertura própria em `carregamento-atomicity.test.ts`; falta ligá-la a esta jornada. |
| 3 | Evento | PASS | Evento persistido e associado à aldeia criada. |
| 4 | Quatro jogos | PASS | Raspadinha, Euromilhões, Poio da Vaca e Rifa criados com pool de 2. |
| 5 | Venda POS | PASS | POST real de participação; 500 cêntimos registados na caixa do vendedor e sem crédito na carteira pessoal. |
| 6 | Compra directa | PASS | POST real de participação; débito de 500 cêntimos e cashback de 25 cêntimos verificados. |
| 7 | Esgotar os quatro jogos | SKIP | Apenas a Rifa tem os dois fluxos de compra percorridos nesta fixture. Não se simulou stock por update directo nem se declarou esgotamento dos outros três jogos. |
| 8 | Sorteios/reveals dos quatro jogos | SKIP | Os jogos não partilham um endpoint genérico: Raspadinha apura na compra; Euromilhões usa grelha/resultado oficial; Poio/Rifa têm commit/reveal e janela próprios. |
| 9 | Reconciliação de carteiras e transações | PASS parcial | Verificados movimentos e saldos resultantes das duas compras. Não foram atribuídos prémios nem verificados vencedor/AuditLog de prémio; essa parte permanece GAP no TODO. |
| 10 | Estorno excepcional e bordas | SKIP | Requer participação premiada, actor autorizado, motivo e efeitos compensatórios; não foi simulada sem a fase 8. A concorrência tem suite própria. |

## Gaps identificados e correções

1. **Expectativa de saldo na compra directa:** a primeira execução falhou com o erro real `expected 525 to be 500` nas fases 6 e 9. O endpoint credita cashback de 25 cêntimos após o débito de 500. A expectativa foi corrigida no commit `aeb61eb425f2819bd100f028be56d0782ba303e5`; não foi identificado bug financeiro.
2. **Lint:** primeira execução do workflow encontrou `prefer-const` em `jogos`. Corrigido no commit `e8361bea7faab69a2c283d67e1d24992966edff8`.
3. **Âmbito da fase 7:** o teste inicialmente passava verificando apenas a Rifa. Foi alterado para SKIP explícito no SHA `68a27901af7848f9a2814d9f0678b79a441f239a`, porque isso não prova esgotamento dos quatro jogos.
4. **Job CI:** o workflow tinha uma lista explícita de comandos PostgreSQL, não um glob genérico para todos os testes. O comando dedicado foi acrescentado em `.github/workflows/ci.yml` no commit `915430939989f2d76351298ccc56ff28822299b4`.

## Evidência do job postgres-mfa

Run `50500098550`, job `155821396035`, step:

```bash
env VITEST_POSTGRES=1 npx vitest run src/__tests__/integration/postgres/full-journey.test.ts --reporter=verbose
```

Output da suite:

```
Test Files  1 passed (1)
Tests       6 passed | 4 skipped (10)
```

Fases PASS: 1, 3, 4, 5, 6 e 9 (fase 9 limitada à reconciliação de compras).  
Fases SKIP: 2, 7, 8 e 10.

A execução anterior, run `50499689504`, job `155820083866`, detectou as duas expectativas de saldo incorrectas (525 recebido vs 500 esperado). A execução posterior passou após a correcção.

## Gaps deferidos

Os passos em falta foram registados em `TODO.md`, secção **9. Jornada integral E2E — PostgreSQL 16 (2026-12-19)**:
- Fase 2: pedido/aprovação de carregamento com OTP;
- Fase 7: vendas próprias e esgotamento dos quatro pools;
- Fase 8: reveals por modalidade;
- Fase 9: atribuição efectiva de prémios e verificação de AuditLog;
- Fase 10: estorno excepcional após prémio e reconciliação compensatória.

## Conclusão

O teste de integração PostgreSQL está commitado e executado. Os resultados comprovam 6 fases verificadas e 4 SKIP/GAP documentados. **Não declarar “jornada completa 10/10” até fechar as fases 2, 7, 8 e 10 e completar a parte de prémios da fase 9.**

Nenhuma escrita foi feita na Neon ou em produção.
