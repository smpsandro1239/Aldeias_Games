# POS-03 / POS-04 — Plano de testes PostgreSQL 16

## Âmbito

A suite cobre a atomicidade financeira de `POST /api/participacoes` e a recuperação da operação POS: stock, participações, números vendidos, carteira, cashbox, isolamento por aldeia, pagamentos pendentes e idempotência.

## Cenários PostgreSQL 16

O ficheiro `src/__tests__/integration/postgres/pos-characterization.test.ts` executa contra PostgreSQL 16 real:

1. Duas vendas concorrentes de números diferentes: stock, totais, participações, números vendidos e caixa.
2. Duas vendas concorrentes do mesmo número: uma única venda confirmada e rollback integral da concorrente.
3. Dois débitos concorrentes de carteira com saldo suficiente para apenas uma operação: um débito, um cashback e rollback da outra operação.
4. Duas chamadas simultâneas com a mesma chave e payload: uma única operação financeira e resposta igual para ambas.
5. Retry depois do commit com a mesma chave: replay da resposta original sem novo débito, venda ou movimento de caixa.
6. Reutilização da mesma chave com payload diferente: HTTP 409 e nenhuma segunda operação.
7. Isolamento entre aldeias: vendedor não pode vender jogo de outra aldeia.
8. Pagamento MB WAY pendente: não é classificado como dinheiro recebido na caixa do vendedor.
9. Duas vendas concorrentes da mesma coordenada de Poio da Vaca: uma única participação e rollback da concorrente.
10. Duas vendas concorrentes do mesmo número na mesma grelha de Euromilhões: reserva única na grelha.
11. Vendas concorrentes de raspadinha com pool configurado: consumo sem reposição, com stock e caixa coerentes.

## Contrato de idempotência

- `POST /api/participacoes` exige `Idempotency-Key` com 8–128 caracteres.
- A chave é scoped ao utilizador autenticado; para convidados, o âmbito deriva do contacto normalizado.
- O hash do pedido é calculado sobre os dados validados e serializados de forma canónica.
- `PosOperation` é criada, os movimentos financeiros são executados e os IDs da resposta são guardados na mesma transacção Prisma.
- Repetições com a mesma chave e payload recebem a resposta reconstruída a partir dos registos originais.
- A mesma chave com payload diferente recebe HTTP 409.
- O registo idempotente guarda apenas IDs e metadados mínimos, evitando duplicar PII na tabela de operações.

## Persistência

Migration: `prisma/migrations/20261202111000_add_pos_operation_idempotency/migration.sql`.

A migration foi aplicada na Neon e registada em `_prisma_migrations`. Foram verificados a tabela `pos_operations`, a chave única `(scope, key)`, o índice temporal e o checksum da migration.

## Evidência e estado

- Workflow CI `46868973833`: job `postgres-mfa` terminou com sucesso, incluindo a suite POS PostgreSQL 16.
- Na mesma execução, TypeScript e ESLint passaram; Vitest geral falhou porque quatro suites de integração ainda usavam helpers sem `Idempotency-Key`.
- Os quatro helpers foram actualizados em `euromilhoes-correcao.test.ts`, `poio-correcao.test.ts`, `rifa-correcao.test.ts` e `seguranca-pagamentos.test.ts`.
- A execução integral após essa correcção ainda está pendente. Não declarar Vitest geral, E2E ou deploy aprovados até existir resultado verde no HEAD actual.

## Limites conhecidos

- O POS integrado no dashboard suporta Rifa, Raspadinha e Euromilhões.
- Poio da Vaca continua no ecrã específico, porque exige selecção de coordenadas.
- O POS regista apenas dinheiro até o checkout MB WAY/cartão estar integrado e confirmado no próprio fluxo.
- A fila offline preserva o payload e a chave idempotente; falhas permanecem pendentes e podem ser sincronizadas quando a ligação regressa.
- A retenção/limpeza periódica de `pos_operations` ainda precisa de política definida.
- Security Audit continua vermelho por dependências de produção vulneráveis; não foi aplicado `npm audit fix --force`.

## Comando CI

```bash
npx vitest run src/__tests__/integration/postgres/pos-characterization.test.ts
```

O teste é ignorado fora de um ambiente cuja `DATABASE_URL` comece por `postgresql://`.
