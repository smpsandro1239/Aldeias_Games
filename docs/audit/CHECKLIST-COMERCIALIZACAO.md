# CHECKLIST-COMERCIALIZACAO — Execução operacional

**Responsável:** Sandro Pereira  
**Estado:** por executar; este documento é um runbook operacional, não uma autorização automática para tráfego/pagamentos reais.  
**Pré-condição:** F0–F4 tecnicamente fechadas; riscos e limitações em `CONFORMIDADE-FINAL.md`.

> Não executar passos destrutivos sem backup/restauro validado, janela de manutenção e confirmação do projecto/branch correcto. Não colocar connection strings, tokens ou dados pessoais nos registos de release.

## Pré-requisitos

- [ ] Confirmar acesso administrativo à Neon e Vercel.
- [ ] Confirmar backup/restore point Neon e possibilidade real de recuperação.
- [ ] Gerar e validar cópia lógica `pg_dump` da Neon actual, guardada fora do repositório.
- [ ] Confirmar secrets Stripe em test mode configurados no ambiente GitHub/Vercel correcto (a prova F4-S2 testou Stripe test mode; não copiar secrets para este documento).
- [ ] Obter/configurar credenciais MB WAY sandbox e validar callback com o fornecedor; não presumir que estão disponíveis.
- [ ] Confirmar domínio, DNS, certificados, SMTP, Sentry/monitorização e acesso aos logs.
- [ ] Rever Termos, Política de Privacidade, informação de vendedor/aldeia, fiscalidade e contratos dos adquirentes com apoio jurídico/contabilístico.
- [ ] Resolver a decisão de produto #25 (fallback Euromilhões).
- [ ] Confirmar decisão formal sobre refunds (#61) e chargebacks (#62).

## Fase 1 — Reconstrução Neon (estimativa: 30 min, variável)

1. [ ] Criar backup final/restore point da Neon actual.
2. [ ] Confirmar que a Neon actual é descartável e que não existem dados reais a preservar.
3. [ ] Apagar/substituir a Neon actual apenas após confirmação do ponto de restauro.
4. [ ] Criar uma Neon nova e vazia, compatível com PostgreSQL 16.
5. [ ] Configurar a connection string apenas no ambiente seguro de execução.
6. [ ] Gerar o schema derivado: `node scripts/gen-postgres-schema.js`.
7. [ ] Aplicar migrations: `npx prisma@6.19.3 migrate deploy --schema prisma/schema.postgres.prisma`.
8. [ ] Executar os seeds aprovados (`prisma/seed.ts`, standard/minimal conforme o ambiente); não executar seed destrutivo fora da base nova/efémera.
9. [ ] Verificar migrations concluídas e sem rollback em `_prisma_migrations`.
10. [ ] Verificar contagem de tabelas e índices com as queries de `MIGRATIONS-RUNBOOK.md`.
11. [ ] Resolver a divergência documental dos enums antes de assinar: o runbook legado refere 21; a prova F4-S3 mais recente refere 23.
12. [ ] Resolver a divergência dos índices: o runbook declara seis, mas a query lista cinco nomes. Confirmar o sexto índice esperado a partir do schema/migrations, sem inventar o nome.
13. [ ] Verificar baseline esperada: 52 tabelas aplicacionais, sujeita à reconciliação do inventário da versão exacta.
14. [ ] Confirmar 16/16 ledger consistency dos datasets de seed (full 6/6, standard 5/5, minimal 5/5) e executar a consulta de reconciliação na nova Neon.
15. [ ] Apontar Vercel para a Neon nova em todos os ambientes aplicáveis.
16. [ ] Fazer redeploy e confirmar conectividade, health, autenticação e isolamento.
17. [ ] Manter a Neon antiga/restaurável durante 24h como rollback, se a política/retention do fornecedor permitir; confirmar efectivamente a janela disponível.

**Regra:** não prosseguir se migrations, drift, contagens ou ledger divergirem. Não usar `prisma migrate resolve` nem SQL manual para contornar falhas.

## Fase 2 — Reconciliação

1. [ ] Executar AG004-RUNBOOK em `--dry-run` na Neon nova.
2. [ ] Rever cada jogo/ID/valor/tipo no JSON produzido.
3. [ ] Se o resultado não corresponder exactamente ao esperado no runbook, parar e investigar.
4. [ ] Obter aprovação explícita antes de `--apply`.
5. [ ] Executar `--apply` apenas após backup recuperável e revisão.
6. [ ] Executar novo `--dry-run`; confirmar zero divergências corrigíveis.
7. [ ] Executar SEED-LEDGER em `--dry-run`; esperado: zero entradas em falta.
8. [ ] Verificar `SUM(Transacao.valorCents)` conforme a convenção documentada e comparar com o saldo de cada utilizador; investigar diferenças sem fazer ajustes manuais.
9. [ ] Guardar JSONs, timestamps UTC, SHA, identificação da branch Neon (não connection string), e ID do backup.

## Fase 3 — Modelo de pagamentos / Merchant of Record

**Decisão obrigatória antes de dinheiro real:** o código mostra adquirência centralizada/híbrida, carteira por utilizador, caixa por vendedor e cofre por aldeia. Não demonstra settlement externo nem prova que a plataforma é legalmente Merchant of Record/agregador. IBAN por aldeia não equivale a payout automático.

### Opção A — agregador / Merchant of Record (se juridicamente e contratualmente suportado)

1. [ ] Contactar Ifthenpay ou EuPago e obter confirmação escrita do produto/contrato adequado.
2. [ ] Identificar entidade jurídica titular da conta de comerciante e responsável pela relação com o participante.
3. [ ] Confirmar por escrito titularidade dos fundos, settlement, segregação e distribuição para IBANs das aldeias.
4. [ ] Confirmar KYC/AML, limites, comissões, refunds, chargebacks, reservas e prazos.
5. [ ] Documentar o fluxo de settlement e reconciliação por aldeia.
6. [ ] Validar com advogado especializado em pagamentos e contabilista/fiscalista.

### Opção B — cada aldeia como comerciante directo

1. [ ] Consultar advogado especializado em serviços de pagamento e enquadramento regulatório.
2. [ ] Confirmar se cada aldeia pode contratar directamente o adquirente e quais os requisitos de onboarding/KYC.
3. [ ] Avaliar produto marketplace/Stripe Connect ou equivalente, apenas após confirmação do fornecedor e desenho técnico.
4. [ ] Confirmar credenciais/webhooks por comerciante e destino de liquidação.
5. [ ] Rever carteira global do utilizador, alocação por aldeia, cofre e reconciliação.
6. [ ] Não aceitar pagamentos reais até implementação e validação do modelo escolhido.

**Não aceitar como substituto:** «aceitar o risco em Termos e Condições» não resolve por si só requisitos legais/licenciamento de serviços de pagamento. Obter parecer jurídico.

## Fase 4 — Validação pré-comercial

- [ ] Smoke test controlado: crédito 10,00 € → compra 2,00 € → saldo esperado 8,00 €, com ledger e referência idempotente.
- [ ] Smoke test de Poio da Vaca: ciclo de sorteio, prova/resultado e registo de entrega do prémio.
- [ ] Smoke test de cada método de pagamento que será efectivamente disponibilizado; Stripe live apenas após plano de rollout e validação própria.
- [ ] MB WAY: não activar até sandbox/credenciais/callback e reconciliação terem prova suficiente.
- [ ] RGPD-001: Admin A → GET participação da aldeia B → 403/404; confirmar sem alteração/exposição de dados. Executar primeiro em ambiente controlado.
- [ ] Confirmar Super Admin cross-tenant permitido apenas conforme política e auditado.
- [ ] Confirmar landing page, Termos, Privacidade, contactos e informação de entidade responsável.
- [ ] Testar backups, restore, alertas, logs e procedimento de incidente.
- [ ] Confirmar que a fila POS offline sincronizou antes de limpar dados do browser ou trocar/perder dispositivo.

## Fase 5 — Comercialização

- [ ] Assinar `CONFORMIDADE-FINAL.md`, incluindo aceitação expressa dos GAPs.
- [ ] Activar monitorização (Sentry/logs/alertas) e definir responsável on-call.
- [ ] Confirmar Merchant of Record/adquirente e settlement com documentação contratual.
- [ ] Comunicar às primeiras aldeias e validar onboarding/IBAN/identidade.
- [ ] Limitar rollout inicial e monitorizar as primeiras 10 vendas.
- [ ] Reconciliar diariamente pagamentos, ledger, caixas, cofres e settlement bancário.
- [ ] Registar incidentes, refunds e chargebacks segundo processo aprovado.

## Critério de passagem

Só marcar «SISTEMA PRONTO PARA COMERCIALIZAÇÃO» depois de todas as fases aplicáveis estarem assinadas, as divergências de schema resolvidas, a reconciliação concluída, o modelo de pagamentos validado juridicamente/contratualmente e os smoke tests aprovados. Até lá, o estado é **pronto para execução operacional pré-comercial, com riscos documentados**.
