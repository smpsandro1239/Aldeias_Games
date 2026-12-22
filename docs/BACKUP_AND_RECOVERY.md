# Backup and Recovery — Aldeias_Games

## Estado e âmbito

Este circuito cria backups PostgreSQL cifrados com age, guarda-os em Cloudflare R2, verifica os bytes por SHA-256 após upload e executa drills de recuperação num PostgreSQL 16 efémero do GitHub Actions. O backup primário é sempre o custom dump de `pg_dump`; os CSV.gz são auxiliares para inspecção e recuperação selectiva e não substituem o dump.

**Nível de protecção só pode ser declarado por evidência operacional:**

| Nível | Evidência necessária | Estado inicial |
|---|---|---|
| 0 | Código e testes CI; nenhuma cópia externa demonstrada | Estado actual até execução real |
| 1 | Dump cifrado e upload concluído | Não demonstrado |
| 2 | Download e SHA-256 de cada ficheiro confirmados em staging e daily | Não demonstrado |
| 3 | Restore drill PASS num PostgreSQL 16 isolado | Não demonstrado |

CI verde valida código; não prova backup externo. Backup verificado não prova recuperação. Só um restore drill PASS demonstra recuperação.

## Arquitectura em cinco camadas

1. **Origem:** ligação PostgreSQL através de `DATABASE_URL_UNPOOLED`; `pg_dump -Fc` é o artefacto primário.
2. **Preparação e cifragem:** oito exports auxiliares CSV.gz; todos os ficheiros cifrados com age usando apenas `AGE_PUBLIC_KEY`. O workflow de backup nunca recebe a chave privada.
3. **Armazenamento:** upload para `backups/staging/<run-id>/`; download posterior e comparação byte-a-byte/SHA-256; só depois publicação em `backups/daily/<YYYY-MM-DD>/`. O `manifest.json` é escrito por último e funciona como marcador de commit lógico.
4. **Retenção e monitorização:** retenção GFS aplicada apenas depois de o backup diário estar verificado; healthchecks ping apenas no sucesso.
5. **Recuperação:** restore drill descarrega o manifesto mais recente válido, verifica os SHA-256 antes de decifrar, restaura num serviço PostgreSQL 16 efémero e valida tabelas, contagens e constraints FK.

## Contagens e semântica do manifesto v1.2

As contagens do dump são capturadas imediatamente antes de `pg_dump`, cada uma numa consulta independente. Até existir validação do snapshot Neon, o manifesto deve conter:

- `dump_table_counts_approximate: true`
- `dump_table_counts_pre_dump: true`
- `dump_table_counts_captured_at`
- `dump_table_counts_semantic: "approx_pre_dump_not_consistent_with_dump"`

Estas contagens **não são transaccionais nem garantem igualdade com o conteúdo do dump**. Os exports CSV.gz são auxiliares e podem representar instantes diferentes. Os seus números e timestamps devem ser identificados separadamente. Não marcar `approximate: false` sem validar primeiro `pg_export_snapshot`/importação no endpoint de teste Neon.

Com `approximate: false`, o restore drill compara contagens exactamente. Com `approximate: true`, exige apenas que uma tabela que tinha contagem pré-dump superior a zero continue não vazia; as oito consultas COUNT(*) têm de executar com sucesso. Tabelas vazias são válidas.

## Inventário físico crítico

Os nomes físicos que o restore valida em `public` são:

- `participacoes`
- `transacoes`
- `audit_logs`
- `vencedores_sorteio`
- `"EstornoExcepcional"` — identificador case-sensitive, sem `@@map`
- `users`
- `aldeias`
- `jogos`

O restore drill também verifica constraints FK não validadas. Não faz qualquer escrita em Neon ou na base de dados de produção.

## Retenção GFS e guardas operacionais — BK-01

`scripts/backup/gfs-retention.mjs` continua a ser uma função pura de cálculo: buffer de dois dias, sete backups diários disponíveis, último backup das quatro semanas ISO completas anteriores e último backup dos doze meses completos anteriores.

**Estado operacional: pruning destrutivo DESATIVADO e bloqueado.** O workflow de backup não executa `aws s3 rm` nem qualquer outra operação de eliminação. A variável opcional `GFS_PRUNE_ENABLED` não desbloqueia a eliminação: mesmo com valor `true`, o script regista BLOCKED e prossegue sem apagar objetos. Valor ausente, inválido ou qualquer erro também não permite eliminação.

A presença de um manifesto não demonstra recuperabilidade. `assessGfsPruneSafety` explicita os gates (manifesto, presença de objetos, tamanhos, hashes, rede, inventário completo e confirmação da última cópia recuperável) e devolve sempre `deletionAuthorized: false`. A validação estática não resolve a corrida entre validação e eliminação; falta um protocolo R2 com precondições/versionamento que torne essa operação segura.

### Dry-run e diagnóstico

O cálculo GFS e a avaliação de segurança são não destrutivos e não necessitam de credenciais R2. Executar:

```bash
node --test scripts/backup/gfs-prune-plan.test.mjs
node --test scripts/backup/gfs-retention.test.mjs
```

A avaliação reporta os gates que falham e o bloqueador permanente `race_safe_delete_protocol_not_implemented`. Nesta fase, não existe comando que transforme o plano em eliminação real. O workflow pode concluir o backup sem executar pruning.

### Condições para futura ativação

- Validar schema e data do manifesto e permitir apenas nomes de objetos esperados.
- Confirmar inventário completo, paginação R2 e ausência de erros de rede.
- Confirmar existência, tamanho e SHA-256 de todos os objetos listados, incluindo o dump primário.
- Demonstrar que pelo menos uma cópia preservada é recuperável por validação de dump e restore drill.
- Preservar a última cópia comprovadamente recuperável.
- Revalidar imediatamente antes de cada remoção e usar precondições de versão/ETag ou mecanismo equivalente contra TOCTOU.
- Restringir a eliminação a chaves sob `backups/daily/YYYY-MM-DD/`, sem aceitar prefixos arbitrários.
- Ter testes com mocks que provem que falhas, estados desconhecidos e inventários incompletos não chamam a API de delete.

Até esses critérios estarem implementados e demonstrados, **BK-01C permanece GAP**. Não executar testes destrutivos nem ativar pruning operacional.

## Workflows e activação

- `.github/workflows/database-backup.yml`: manual e diário às 04:00 UTC. Agendamento bloqueado salvo `BACKUP_ENABLED=true`; `workflow_dispatch` permite teste manual sem activar a variável.
- `.github/workflows/restore-drill.yml`: manual e mensal às 06:00 UTC no dia 1. Agendamento bloqueado salvo `RESTORE_DRILL_ENABLED=true`; dispatch manual continua disponível.
- Ambos têm concorrência serializada e não cancelam execuções em curso.

Não activar as variáveis até configurar e testar todos os secrets, executar backup manual com sucesso e executar restore drill PASS. A execução manual não deve ser interpretada como autorização para activar agendamento.

## Configuração GitHub

Repository Variables:
- `AGE_PUBLIC_KEY`
- `R2_ACCOUNT_ID`
- `R2_BUCKET` (nome recomendado: `aldeias-games-backups`)
- `BACKUP_ENABLED=false`
- `RESTORE_DRILL_ENABLED=false`

Repository Secrets:
- `DATABASE_URL_UNPOOLED` — endpoint unpooled da base de dados correcta.
- `AGE_PRIVATE_KEY` — apenas consumida pelo restore drill.
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `HC_PING_URL`
- `HC_DRILL_PING_URL`

Opcional para desbloquear o gate de capacidade de snapshot Neon:
- `NEON_TEST_DATABASE_URL_UNPOOLED` — exclusivamente uma base de dados Neon de teste, nunca produção.

Não inserir valores de secrets em issues, logs, documentação ou chat. A chave privada age deve ser guardada fora do GitHub num cofre físico e num gestor de palavras-passe com controlo de acesso. A chave privada não deve ser incluída no workflow de backup.

## Preparação de Cloudflare R2 e monitorização

1. Criar bucket privado `aldeias-games-backups`.
2. Criar credencial dedicada com Object Read, Write e List limitada a esse bucket; não reutilizar credenciais globais.
3. Activar MFA na conta Cloudflare e proteger o acesso administrativo.
4. Gerar um par de chaves age localmente; guardar a chave privada em cofre físico e gestor de palavras-passe. Publicar apenas a chave pública em `AGE_PUBLIC_KEY`.
5. Criar dois checks healthchecks.io: backup com janela de 26 horas; restore drill com janela de 33 dias. Guardar os ping URLs como secrets.
6. Configurar as variables e secrets indicados acima. Manter as duas flags de agendamento a `false` durante a fase de aceitação.

## Runbook de aceitação

1. Confirmar que o bucket existe, é privado e a credencial tem apenas o âmbito necessário.
2. Configurar secrets/variables sem expor os respectivos valores.
3. Executar manualmente `Database backup (encrypted R2)`.
4. Exigir upload staging, download/verificação SHA-256 de todos os ficheiros, publicação daily e manifesto legível. Isto permite, no máximo, nível 2.
5. Executar manualmente `PostgreSQL 16 restore drill`.
6. Exigir relatório JSON com `result: PASS`, as oito tabelas verificadas, `table_counts_verified: true` e `referential_integrity_ok: true`. Só então existe nível 3.
7. Guardar os relatórios como evidência. A activação dos schedules é uma decisão operacional posterior do responsável pelo sistema.

O relatório do drill é artefacto do workflow e cópia em `backups/drills/<run-id>/`; não é commitado no repositório. Mesmo em falha, o script tenta produzir `restore-drill-report.json` com `failed_step` e `failure_reason`.

## Disaster recovery

### Cenário A — indisponibilidade da base de dados

Suspender operações que escrevam dados; identificar o último manifesto daily válido; confirmar SHA-256 dos ficheiros; decifrar com a chave privada sob controlo; restaurar primeiro num PostgreSQL isolado; validar integridade e contagens; só depois preparar cutover controlado. Nunca restaurar directamente sobre produção durante o diagnóstico.

### Cenário B — corrupção lógica ou eliminação acidental

Preservar a instância afectada para investigação; escolher backup anterior ao incidente; restaurar em ambiente isolado; usar exports CSV.gz apenas para análise/recuperação selectiva com validação explícita. Os exports não são garantidamente consistentes com o dump primário.

### Cenário C — perda/compromisso de credenciais

Revogar a credencial R2 comprometida e emitir outra limitada ao bucket; preservar a chave privada age em cofre offline; se a chave privada estiver comprometida, gerar novo par e planear re-cifragem dos backups sob procedimento controlado. Sem a chave privada correcta, os backups cifrados não são recuperáveis.

## RPO, RTO, custos e limites

RPO pretendido: até 24 horas, condicionado ao sucesso do backup diário e à disponibilidade do endpoint. RTO é um alvo operacional a medir nos drills, não uma garantia; depende do volume, throughput, limites do provider e intervenção humana.

O custo mensal pode ser próximo de **$0** em volumes pequenos e dentro de quotas gratuitas, mas não é garantido: armazenamento, operações, egress, healthchecks e alterações de preços/limites podem gerar custos. Monitorizar utilização e facturação.

O snapshot/backup gerido pelo plano Neon Free (quando disponível) é independente deste circuito off-site; não substitui o backup cifrado em R2. O Gate 1 de snapshot Neon permanece BLOCKED enquanto `NEON_TEST_DATABASE_URL_UNPOOLED` não estiver configurado e validado.

## Limitações conhecidas e segurança

- A cópia auxiliar CSV.gz não é transaccionalmente sincronizada com o dump.
- Enquanto o snapshot Neon não estiver validado, as contagens do dump são aproximadas e pré-dump.
- R2, age e healthchecks não são considerados configurados só porque os workflows existem.
- Nenhum workflow activa automaticamente as flags de agendamento.
- O nível de protecção deve permanecer 0 até existirem provas reais; não declarar níveis 1–3 por inferência a partir de CI.


## Validação de integridade R2 — BK-01B

`scripts/backup/r2-integrity.mjs` valida, sem escrita, manifestos no formato real v1.2 produzido por `backup-database.sh`. O manifesto lista os ficheiros cifrados `.age` com `name`, `role`, `size_bytes` e `sha256`; os sidecars `.sha256` são objectos separados. A chave R2 é construída exclusivamente a partir do prefixo diário validado e do nome simples do ficheiro.

O validador exige JSON válido, versão 1.2, data/run/timestamp, um único dump primário, nomes seguros e únicos, tamanho positivo e SHA-256 hexadecimal. Percorre todas as páginas do inventário e falha perante paginação incompleta, respostas parciais, chaves repetidas, objectos esperados em falta ou objectos inesperados no prefixo. Lê o conteúdo integral de cada ficheiro, calcula SHA-256 localmente e compara tamanho, hash e sidecar no formato produzido por `sha256sum`.

A interface é deliberadamente read-only: apenas `listObjectsV2` e `getObject` são invocados. Os testes usam fixtures determinísticas e um cliente mock; não contactam Cloudflare R2 nem Neon. O workflow `backup-schema-gates.yml` executa estes testes juntamente com os testes GFS e os gates PostgreSQL 16.

**Limites:** BK-01B-CODE/TEST não equivalem a validação de objectos reais. BK-01B-REAL permanece GAP até uma execução externa explicitamente autorizada. A validação não implementa nem autoriza pruning: `deletionAuthorized` permanece sempre `false`; BK-01C continua bloqueado.
