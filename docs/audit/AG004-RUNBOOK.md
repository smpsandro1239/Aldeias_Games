# AG-004 — Runbook de reconciliação em produção

## Âmbito e pré-condições

Este procedimento destina-se a uma execução manual e controlada contra a Neon de produção, após revisão do PR que introduziu AG-004. O teste de CI usa SQLite efémera e não constitui uma leitura dos dados reais da Neon.

- O script é read-only por omissão; usar explicitamente `--dry-run` para validar e `--apply` para escrever.
- Não executar `--apply` sem backup recuperável, revisão do JSON e autorização operacional do responsável.
- Confirmar que o URL aponta para o projecto/branch Neon de produção correcto e que não existem deploys ou operações administrativas concorrentes.

## Backup obrigatório — antes de qualquer escrita

O Sandro deve criar e confirmar um backup/restore point da branch Neon de produção através da consola Neon (ou do mecanismo de backup aprovado pela operação). Registar o identificador do restore point, a hora UTC e a branch. Não avançar se o backup não estiver concluído e recuperável.

Como cópia lógica adicional, quando `pg_dump` estiver disponível e autorizado:

```bash
umask 077
export DATABASE_URL="<neon-production>"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl \
  --file="/tmp/aldeias-games-before-ag004-$(date -u +%Y%m%dT%H%M%SZ).dump"
unset DATABASE_URL
```

Guardar o ficheiro num local seguro, fora do repositório, e confirmar que o comando terminou com código 0 e que o ficheiro não está vazio.

## Passo 1 — validar sem corrigir

```bash
DATABASE_URL="<neon-production>" \
  bun run scripts/reconcile-game-totals.ts --dry-run > \
  /tmp/ag004-prod-dry-run.json

cat /tmp/ag004-prod-dry-run.json
```

Rever manualmente cada entrada de `detalhes`, incluindo nome/ID, tipo, valores `antes` e `depois`, e `corrigivel`.

O padrão actualmente reportado a validar é de quatro jogos:
- Poio: `backfill_historico`, 0 € / 0 → 30 € / 1.
- Rifa: `backfill_historico`, 0 € / 0 → 4 € / 1.
- Raspadinha: `soma_em_falta`, 4,50 € / 4 → 6 € / 4.
- Euromilhões: `soma_divergente`, 20 € / 3 → mantém 20 € / 3, apenas alerta manual.

**Não aplicar** se surgirem jogos inesperados, IDs/nome/valores diferentes, tipos diferentes, menos/mais de quatro divergências, ou se o relatório não corresponder aos registos fonte. Interromper, preservar o JSON, investigar a origem dos registos e actualizar a análise/testes/runbook. Não excluir silenciosamente jogos nem editar dados manualmente para forçar o resultado esperado.

## Passo 2 — aplicar após revisão e autorização

Só depois do backup confirmado e da aprovação manual do Passo 1:

```bash
DATABASE_URL="<neon-production>" \
  bun run scripts/reconcile-game-totals.ts --apply
```

O modo `--apply` executa as actualizações e os respectivos registos de auditoria numa única transacção Prisma. Se ocorrer erro, a transacção deve fazer rollback integral; guardar o output e não repetir às cegas.

## Passo 3 — verificar depois da aplicação

```bash
DATABASE_URL="<neon-production>" \
  bun run scripts/reconcile-game-totals.ts --dry-run > \
  /tmp/ag004-prod-post-dry-run.json

cat /tmp/ag004-prod-post-dry-run.json
```

Esperado: zero divergências corrigíveis. O Euromilhões pode continuar a surgir como `soma_divergente`, não corrigível, até revisão manual. Confirmar também directamente na Neon os totais finais e os registos `audit_logs` correspondentes.

## Reversão / incidente

O script **não implementa `--rollback`**. Não inventar nem tentar um argumento de rollback. A reversão operacional deve usar o restore point Neon criado antes da execução, ou restaurar a cópia lógica validada, seguindo o procedimento de recuperação aprovado para a aplicação.

Se houver resultado inesperado, falha parcial reportada, divergência pós-aplicação ou dúvida sobre a integridade:
1. Parar imediatamente novas execuções e operações administrativas relacionadas.
2. Preservar os dois JSON, logs do terminal, SHA do código, hora UTC e ID do backup.
3. Não fazer correcções SQL manuais nem voltar a executar `--apply`.
4. Avaliar com o responsável a restauração do restore point Neon; validar impacto de quaisquer escritas legítimas ocorridas depois do backup antes de restaurar.
5. Após recuperação, executar novamente o dry-run e reconciliar os dados de auditoria antes de retomar a operação.

A restauração de backup pode reverter outras escritas posteriores ao ponto de recuperação. A decisão e execução de restore pertencem ao responsável pela operação Neon.
