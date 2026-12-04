# Jogos — regras implementadas, ciclo de vida e limites

> Documento factual baseado nos handlers, utilitários, páginas e testes consultados em `main`. Descreve comportamento de código; não constitui certificação matemática, auditoria independente, autorização legal ou aprovação para comercialização.

## 1. Estado e âmbito

O catálogo de páginas consultado inclui quatro jogos: Poio da Vaca, Rifa, Raspadinha Premium e Euromilhões. A API separa a criação de participações (`POST /api/participacoes`) dos handlers específicos em `src/app/api/participacoes/_lib/`.

| Jogo | Estado observado | Apuramento |
|---|---|---|
| Poio da Vaca | 🟢 Implementado no fluxo consultado | Commit/reveal do sorteio final |
| Rifa | 🟢 Implementado no fluxo consultado | Commit/reveal do sorteio final |
| Raspadinha Premium | 🟢 Implementado no fluxo consultado | Resultado individual no momento da compra; sem segundo sorteio |
| Euromilhões | 🟢 Implementado no fluxo consultado | Número oficial associado à data da grelha |
| Probabilidades globais e certificação independente | 🔴 Não demonstradas por este documento | Exigem análise matemática e evidência independente |

O estado 🟢 significa que existe implementação identificável nos caminhos consultados; não significa que todas as combinações, integrações externas, prémios ou operações reais tenham sido testados de ponta a ponta.

## 2. Ciclo comum de participação

1. O cliente escolhe um jogo e envia a participação para `POST /api/participacoes`.
2. O endpoint valida a sessão quando aplicável, permissões, dados e chave `Idempotency-Key`.
3. O handler do tipo de jogo valida a selecção e prepara os dados específicos.
4. A criação e os efeitos financeiros são executados no fluxo transaccional do endpoint, com controlos de stock e validações transaccionais específicas.
5. O estado de pagamento distingue participações pendentes/processadas de participações concluídas. Uma participação pendente não deve ser tratada como venda paga.
6. Os prémios de raspadinha são reclamados através de `POST /api/participacoes/[id]/claim-premio`; os jogos de sorteio final seguem o processo de fecho/compromisso/revelação aplicável.

A implementação usa idempotência para o endpoint de participações. Repetir a mesma chave com conteúdo diferente é conflito; uma operação ainda sem resposta confirmada devolve conflito e pede repetição do mesmo pedido.

## 3. Poio da Vaca

### Selecção e venda

- A configuração normaliza as colunas em letras e o número de casas por coluna; quando não existe configuração, as dimensões do campo servem de fallback.
- A selecção aceita coordenadas `{ letra, numero }` e o formato legado `{ x, y }`.
- Cada coordenada tem de pertencer ao campo, estar dentro dos limites e não estar duplicada.
- Coordenadas já ocupadas por participações pendentes, em processamento ou concluídas são consideradas indisponíveis na validação inicial.
- A validação é repetida dentro da transacção para reduzir corridas entre vendas concorrentes.
- O handler cria uma participação por quadrado, com dados de verificação próprios.

### Sorteio e transparência

O endpoint `PATCH /api/sorteios` aceita a acção `commit` para Poio. O compromisso cria uma server seed aleatória, salt, timestamp e hash SHA-256, grava o compromisso no jogo e num registo `Sorteio`, e regista auditoria na mesma transacção. Pode existir também compromisso de client seed.

O `POST /api/sorteios` faz reveal: exige jogo fechado, compromisso pendente correspondente e, quando foi comprometida client seed, a seed fornecida tem de corresponder ao hash. O hash final é convertido num índice determinístico do campo; o resultado é comparado com as coordenadas vendidas. O jogo, o registo do sorteio e o vencedor são actualizados com guardas condicionais dentro de uma transacção.

O modo `dryRun` é uma simulação e não persiste o vencedor nem finaliza o jogo. Não deve ser confundido com um sorteio oficial.

## 4. Rifa

### Selecção e venda

- A selecção tem de conter exactamente tantos números quantos os indicados em `quantidade`.
- Não são aceites números duplicados na mesma selecção.
- A disponibilidade é verificada através de `NumeroVendido` dentro da transacção.
- O modelo tem uma restrição única por `(jogoId, numero)`, usada como salvaguarda final contra venda duplicada.
- Cada participação representa um número e recebe os seus próprios dados/hash de verificação.
- Após criar as participações, o handler associa cada uma ao respectivo número vendido.

### Sorteio

A Rifa usa o fluxo de commit/reveal partilhado em `/api/sorteios`. No reveal, o índice determinístico escolhe uma participação paga da lista ordenada por criação. O jogo só pode ser revelado depois de fechado e de existir um compromisso pendente consistente. A transacção protege a finalização e a atribuição do vencedor contra execução concorrente.

## 5. Raspadinha Premium

### Resultado e pool

A raspadinha é apurada no momento da compra; não utiliza o commit/reveal do sorteio final.

O handler valida que existem prémios configurados, que a soma das percentagens não excede 100% e que existe stock suficiente. A configuração pode ainda conter limites como `maxGanhadores` e `maxPremioTotal`, avaliados dentro da transacção.

O código contém dois mecanismos:
- Um gerador de resultado baseado em inteiro aleatório criptográfico e percentagens convertidas em pontos-base.
- Um pool sem reposição, construído a partir de `round(stock × percentagem / 100)` cópias de cada prémio, completado com `Sem prémio` e baralhado com Fisher–Yates usando `crypto.randomInt`.

Quando o pool está presente na configuração, o handler consome resultados do pool dentro da transacção. A configuração é actualizada para que os prémios sejam consumidos sem reposição. O código limita o tamanho do pool ao stock se o arredondamento ultrapassar o total.

A grelha visual tem nove posições. O resultado de vitória é reflectido na grelha e a reclamação identifica três símbolos iguais com valor positivo, ou usa os campos de resultado persistidos como compatibilidade.

### Reclamação do prémio

O endpoint `POST /api/participacoes/[id]/claim-premio` suporta:
- `carteira`: crédito para o utilizador elegível;
- `cofre`: cria pedido de depósito pendente;
- `jogar_novamente`: converte o prémio em saldo do vendedor;
- `pagar_cliente`: paga através da caixa do vendedor.

As opções dependem do papel e da pertença à aldeia. A marcação `premioEntregue` usa actualização condicional dentro de transacção para impedir reclamação duplicada. A caixa do vendedor é debitada no pagamento em dinheiro; a entrega ao cofre depende de confirmação do pedido.

## 6. Euromilhões

### Grelhas e selecção

- Uma grelha é criada associada a um jogo, com estado inicial `aberta`, números ocupados vazios e datas calculadas a partir da hora oficial e da próxima sexta-feira.
- A validação da participação aceita números inteiros de 1 a 50, sem duplicados, e respeita `maxNumeros` configurado (limitado a 50; por omissão 50).
- A participação é associada a uma grelha válida do jogo. O handler verifica a data/estado e o bloqueio temporal da grelha.
- O endpoint de fecho muda uma grelha aberta para `preenchida`. Quando todas as grelhas do jogo deixam de estar abertas, o jogo pai é marcado como finalizado.

### Resultado oficial

O endpoint `PUT /api/euromilhoes/grelhas/[id]/sortear`:
- exige grelha preenchida e números vendidos;
- exige data de sorteio configurada;
- consulta a fonte externa `getLatestFirstNumber()`;
- rejeita número fora do intervalo 1–50, resultado sem data, data inválida ou data diferente da data calendarizada;
- não permite introduzir manualmente um número alternativo;
- marca a grelha como sorteada através de claim condicional dentro de transacção;
- procura uma participação paga que contenha o número oficial e, se existir, marca-a como vencedora;
- regista auditoria com fonte e data do resultado.

O código consultado credita o valor de prémio configurado na carteira do vencedor e cria transacção/notificação quando o número vencedor foi vendido. O valor tem validação de finitude, não negatividade e duas casas decimais. A existência de uma integração externa operacional e a exactidão/actualidade dos resultados dependem do fornecedor e não são certificadas aqui.

## 7. Controlos comuns e auditoria

- Os endpoints de sorteio final exigem autenticação e permissão `MANAGE_ALDEIA`; o âmbito da aldeia é verificado para administradores de aldeia.
- Os endpoints de gestão de grelhas Euromilhões verificam acesso à aldeia e permissão de gestão, com bypass explícito para `super_admin`.
- O endpoint de participações exige `Idempotency-Key`, valida o conteúdo associado à chave e suporta replay da resposta confirmada.
- Os handlers específicos fazem validação inicial e, quando aplicável, validação adicional dentro da transacção.
- O sorteio final de Poio/Rifa grava compromisso, reveal e eventos de auditoria. Isto não equivale a uma auditoria independente da implementação, da fonte de aleatoriedade ou do ambiente de execução.

## 8. Limitações e pontos que exigem validação adicional

1. **Raspadinha — probabilidades:** o pool arredonda cada quantidade de prémio individualmente e corta o excedente quando a soma excede o stock. A distribuição efectiva pode, por isso, divergir das percentagens nominais. As percentagens não devem ser apresentadas como probabilidades exactas sem calcular e validar o pool concreto.
2. **Raspadinha — transparência:** não existe commit/reveal do sorteio final. Os campos de hash/seed de participação não demonstram, por si só, que o resultado era imprevisível para o operador antes da compra.
3. **Poio — casas sem vencedor:** o algoritmo pode seleccionar uma coordenada que não tenha sido vendida; o código então não encontra vencedor. A regra de destino do valor correspondente deve estar explicitamente definida e verificada nos fluxos financeiros.
4. **Rifa — universo de sorteio:** o reveal escolhe entre participações pagas, não entre todos os números possíveis. A comunicação pública deve explicar esta regra e a relação entre cada número e a participação.
5. **Euromilhões — fonte externa:** a conclusão depende da resposta da API externa e da correspondência exacta da data. É necessário monitorizar indisponibilidade, alterações de formato e reconciliação de grelhas bloqueadas.
6. **Prémios e dinheiro:** a implementação observada inclui campos monetários e créditos em saldo; este documento não certifica precisão financeira global, liquidação bancária, fiscalidade, nem suficiência de fundos.
7. **Concorrência e falhas:** os handlers usam transacções/claims em pontos críticos, mas este documento não substitui testes de carga, falhas de processo, repetição de webhooks ou testes de concorrência em PostgreSQL.
8. **Regras comerciais e legais:** preços, percentagens, limites, elegibilidade e condições de participação dependem da configuração e dos requisitos legais aplicáveis. Não inferir conformidade legal a partir da existência do código.

## 9. Código e testes de referência

- Participações: `src/app/api/participacoes/route.ts`
- Handlers: `src/app/api/participacoes/_lib/poio.ts`, `rifa.ts`, `raspadinha.ts`, `euromilhoes.ts`
- Commit/reveal: `src/app/api/sorteios/route.ts`, `src/lib/lottery-utils.ts`
- Grelhas Euromilhões: `src/app/api/euromilhoes/grelhas/`
- Reclamação de prémios: `src/app/api/participacoes/[id]/claim-premio/route.ts`
- Testes: `src/__tests__/unit/raspadinha-critical.test.ts`, `src/__tests__/unit/raspadinha.test.ts` e testes de integração em `src/__tests__/integration/real-db/`.

Os testes existentes são evidência de cenários cobertos, não prova de exaustividade. Consultar os resultados correntes dos workflows antes de qualquer release.
