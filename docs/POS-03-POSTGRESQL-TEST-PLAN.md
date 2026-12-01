# POS-03 — Plano de testes PostgreSQL 16

## Âmbito desta fase

Esta fase é exclusivamente de testes e fixtures. Não altera modelos Prisma, migrations, endpoints de produção, handlers de jogos ou a fila offline.

A entidade `PosOperation` ainda não existe nesta referência. Por isso, os testes abaixo caracterizam o comportamento financeiro actualmente implementado em `POST /api/participacoes`; não afirmam que a futura API POS já oferece idempotência.

## Cenários incluídos

O ficheiro `src/__tests__/integration/postgres/pos-characterization.test.ts` executa contra PostgreSQL 16 real:

1. Duas vendas concorrentes de números diferentes: stock, totais, participações, números vendidos e caixa.
2. Duas vendas concorrentes do mesmo número: uma única venda confirmada e rollback integral da concorrente.
3. Dois débitos concorrentes de carteira com saldo suficiente para apenas uma operação: um débito, um cashback e rollback da outra operação.
4. Resposta HTTP perdida após commit e repetição da mesma chave: demonstra a ausência actual de idempotência na rota existente, usando raspadinha para que não exista uma constraint de número a mascarar a lacuna.
5. Isolamento entre aldeias: vendedor não pode vender jogo de outra aldeia.
6. Pagamento MB WAY pendente: não é classificado como dinheiro recebido na caixa do vendedor.
7. Duas vendas concorrentes da mesma coordenada de Poio da Vaca: uma única participação, um único movimento de caixa e rollback da concorrente. A rota devolve actualmente HTTP 500 para a colisão esperada, porque o texto de erro do handler (`já foi vendida`) não corresponde à condição de classificação da rota (`já foi vendido`); o teste preserva esta caracterização sem alterar produção.
8. Duas vendas concorrentes do mesmo número na mesma grelha de Euromilhões: reserva única na grelha, uma participação e um único movimento de caixa.
9. Duas vendas concorrentes de raspadinha com pool configurado: dois bilhetes consomem exactamente dois elementos do pool, sem reposição, com stock e caixa coerentes.

## Limites conhecidos

- Os cenários 1–3 e 7–9 verificam atomicidade do circuito actual, não a idempotência de `PosOperation`.
- Os cenários 7–9 foram adicionados na segunda ronda. A primeira execução PostgreSQL 16 passou os cenários 8 e 9; o cenário 7 identificou o retorno HTTP 500 descrito acima. Após ajustar a expectativa para caracterizar o comportamento actual, é necessária nova execução CI para validar a suite completa.
- O cenário 4 é uma caracterização explícita da falha actual: a rota ignora o cabeçalho `Idempotency-Key` e aceita duas operações iguais.
- O cenário 6 caracteriza apenas o estado pendente MB WAY. A recuperação de uma cobrança externa aceite pelo fornecedor antes de a referência ser persistida não pode ser exercitada sem intenção POS persistente e integração própria. Continua como requisito de desenho/implementação, não como teste aprovado.
- A selecção de contexto activo por utilizador multi-aldeia continua por testar: o endpoint actual recebe um utilizador autenticado com um único `aldeiaId` efectivo e não expõe ainda um contrato POS de contexto explícito.
- Não se introduz qualquer schema ou migration nesta fase.
- A execução só é considerada validada após resultado do job CI com PostgreSQL 16.

## Comando CI

```bash
npx vitest run src/__tests__/integration/postgres/pos-characterization.test.ts
```

O teste é ignorado fora de um ambiente cuja `DATABASE_URL` comece por `postgresql://`.
