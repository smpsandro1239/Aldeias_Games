# Jornada integral da plataforma — PostgreSQL 16

**Data:** 2026-12-19  
**Repositório:** `smpsandro1239/Aldeias_Games`  
**Teste:** `src/__tests__/integration/postgres/full-journey.test.ts`  
**SHA do teste executado:** `5a9c3c86c78303ecd70fb4323d3117ec4d2658cb`  
**Execução PostgreSQL:** CI run `50508037061`, job `postgres-mfa` ID `155845886712`

## Resultado verificado

Output real do Vitest no job `postgres-mfa`:

```
✓ src/__tests__/integration/postgres/full-journey.test.ts
Test Files  1 passed (1)
Tests       7 passed | 3 skipped (10)
```

O resultado da execução comprova 7 testes PASS e 3 SKIP. A jornada ainda não está concluída 10/10.

## Estado por fase

| Fase | Âmbito | Estado | Evidência / limite |
|---|---|---|---|
| 1 | Bootstrap: aldeia, admin, vendedor e 3 jogadores | PASS | Fixture PostgreSQL e isolamento por aldeia. |
| 2 | Carregamento manual + aprovação + saldo | PASS | Pedido de 2.500 cêntimos criado, endpoint admin de confirmação executado; saldo, estado, transação, notificação e AuditLog verificados. |
| 3 | Evento | PASS | Evento persistido e associado à aldeia. |
| 4 | Criação dos quatro jogos | PASS | Raspadinha, Euromilhões, Poio da Vaca e Rifa, pool inicial 2. |
| 5 | Venda POS | PASS | Endpoint real de participação; caixa do vendedor +500 cêntimos, carteira pessoal não creditada. |
| 6 | Compra directa | PASS | Endpoint real; débito 500 cêntimos e cashback 25 cêntimos, saldo final 525. |
| 7 | Esgotar os quatro jogos | SKIP — Test issue | A fixture ainda só percorre POS/compra da Rifa. Os outros jogos exigem payloads próprios (coordenadas Poio, grelha/números Euromilhões e reveal da Raspadinha); o teste anterior não demonstrava esgotamento. Não é um bloqueio conhecido da plataforma. |
| 8 | Sorteios/reveals | SKIP — Test issue + External dependency parcial | O endpoint `/api/sorteios` suporta commit/reveal para Poio/Rifa; a Raspadinha é revelada no acto de compra. Euromilhões usa `getLatestFirstNumber` e valida resultado/data oficial, logo exige mock controlado da API para teste determinístico. O skip global foi demasiado abrangente: não prova impossibilidade dos fluxos internos. |
| 9 | Reconciliação financeira/prémios | PASS parcial | Verifica as duas vendas, caixa, saldo e ledger. Ainda não valida prémio atribuído, vencedor, AuditLog de reveal nem notificação de sorteio. |
| 10 | Estorno excepcional | SKIP — Test issue | O endpoint existe e exige super_admin, idempotency key, código de motivo, descrição, referência de evidência e participação com resultado final. A fixture ainda não produz um vencedor/reveal e não prepara os requisitos do endpoint. Não foi demonstrado um platform gap. |

## Razões dos skips originais e decisão

| Fase | Razão codificada no skip | Classificação | Decisão |
|---|---|---|---|
| 2 | “fluxo de pedido/aprovação exige OTP e autorização operacional; coberto isoladamente…” | Test issue | Resolvido. A aprovação manual de carregamento é exercitada directamente através do endpoint administrativo; a API credita a carteira e cria transação, notificação e AuditLog. |
| 7 | “apenas a Rifa tem vendas POS + compra directa nesta fixture…” | Test issue | Ainda aberto. Acrescentar vendas específicas para os três jogos restantes e confirmar stock zero/participações. |
| 8 | “não é válido aplicar um endpoint de sorteio genérico aos quatro jogos…” | Test issue + External dependency parcial | Ainda aberto. Testar commit/reveal Poio e Rifa, resultado instantâneo Raspadinha e mock determinístico de resultado oficial Euromilhões. |
| 10 | “requer motivo, actor com permissão e estado de prémio elegível…” | Test issue | Ainda aberto. Produzir vencedor real na fase 8 e chamar estorno excepcional com super_admin e prova. |

## Bugs e correções durante a execução

1. **Cashback:** a compra directa debitou 500 e creditou cashback de 25 cêntimos. A expectativa original de 500 estava errada; corrigida no SHA `aeb61eb425f2819bd100f028be56d0782ba303e5`. Não foi identificado bug financeiro.
2. **Lint:** `prefer-const` em `jogos`, corrigido no SHA `e8361bea7faab69a2c283d67e1d24992966edff8`.
3. **Fase 7:** substituída a falsa verificação de stock da Rifa por SKIP explícito, no SHA `68a27901af7848f9a2814d9f0678b79a441f239a`.
4. **Fase 2:** removido o skip e acrescentado teste real de pedido de carregamento manual + aprovação administrativa no SHA `5a9c3c86c78303ecd70fb4323d3117ec4d2658cb`. Resultado: PASS no PostgreSQL 16.

## Evidência do job

Run `50508037061`, job `postgres-mfa` ID `155845886712`. O output verbose identifica explicitamente PASS nas fases 1, 2, 3, 4, 5, 6 e 9; SKIP nas fases 7, 8 e 10. Resultado da suite: `7 passed | 3 skipped (10)`.

## Próximas acções em TODO.md

- Fase 7: vendas de Raspadinha, Euromilhões e Poio via payloads específicos e confirmação de stock/participações.
- Fase 8: Poio/Rifa commit + reveal; Raspadinha instantânea; mock de `getLatestFirstNumber` para Euromilhões com data oficial correspondente.
- Fase 9: verificar prémio, vencedor, crédito na carteira, transação, AuditLog e notificação após reveal.
- Fase 10: estorno excepcional pós-resultado com super_admin, idempotency key, reasonCode, reasonDetails e evidenceReference; verificar reembolso e concorrência.

Nenhuma alteração foi feita na Neon ou em produção.
