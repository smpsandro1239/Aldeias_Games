# Riscos — Aldeias Games 2026

## RISK-PAY-001 — Stripe test mode não configurado
- Estado: aberto
- Impacto: E2E real com Stripe não verificável.
- Bloqueia produção? NÃO — a lógica interna é testada com mocks; a integração real permanece por validar.
- Ação: configurar `STRIPE_SECRET_KEY` de test mode nos GitHub Secrets.

## RISK-PAY-002 — MBWay sandbox não configurado
- Estado: aberto
- Impacto: E2E real com MBWay não verificável.
- Bloqueia produção? NÃO — a lógica interna é testada com mocks; a integração real permanece por validar.
- Ação: configurar as credenciais `MBWAY_*` de sandbox nos GitHub Secrets.

## RISK-AG004 — Backfill histórico não actualizou contadores
- Estado: em correcção (PR #3).
- Impacto: foram reportados 4 jogos com `totalAngariado` desactualizado; a extensão real e os valores carecem de reconciliação em ambiente de produção.
- Bloqueia produção? NÃO após execução controlada e validação do script de reconciliação.
- Ação: executar `scripts/reconcile-game-totals.ts --dry-run`, rever alertas e só depois aplicar com `--apply`.

## RISK-MIGRATIONS — 13 zero-step migrations
- Estado: aberto.
- Impacto: o histórico de migrations não é, isoladamente, uma fonte de verdade completa do schema.
- Bloqueia produção? NÃO, desde que o schema actual e o processo de deploy sejam validados.
- Ação: auditoria futura em PR separado.
