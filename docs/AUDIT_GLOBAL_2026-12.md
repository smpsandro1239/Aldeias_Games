# Auditoria Global — Dezembro 2026

## Sumário executivo

- 4 jogos auditados end-to-end: Raspadinha, Euromilhões, Poio da Vaca e Rifa.
- 4/4 workflows obrigatórios SUCCESS em cada SHA de fecho indicado nos relatórios individuais.
- 0 críticos / 0 altos abertos no âmbito específico dos quatro jogos.
- Existem pendências transversais fora do âmbito de fecho dos jogos: Item K (acesso Vercel → Neon), migration ainda não aplicada na Neon e deferrals classificados como MÉDIA.
- O estado verde dos workflows não constitui certificação global de segurança, reconciliação financeira ou prontidão comercial.

## Jogos auditados

| Jogo | Modelo | SHA fecho | 12/12 estágios | Concorrência PostgreSQL | Docs |
|------|--------|-----------|----------------|-------------------------|------|
| Raspadinha | Instantânea, prémio server-side | `00402eca` | ✅ | 5/5 | `docs/RASPADINHA_AUDIT.md` |
| Euromilhões | Grelha 1 número, API externa | `c61d5e01` | ✅ | 9/9 | `docs/EUROMILHOES_AUDIT.md` |
| Poio da Vaca | Coordenadas letra+número, commit/reveal | `6fd18921` | ✅ | 6/6 | `docs/POIO_AUDIT.md` |
| Rifa | Bilhetes numéricos, agendado, vencedor garantido | `b3b9fd6e` | ✅ | 5/5 | `docs/RIFA_AUDIT.md` |

Nota: “12/12 estágios” representa a conclusão da análise de cada fluxo, incluindo estados DEFERIDO ou NÃO APLICÁVEL quando documentados; não significa que todos os controlos estejam implementados. Consultar cada relatório para as ressalvas e evidência detalhada.

## Bugs reais corrigidos durante auditorias

- Bug temporal de `getNextFriday()`: fronteira/cutoff de sexta-feira às 19:30 (Euromilhões).
- Bug HTTP 400 → 409 em race de grelha fechada (Euromilhões).
- Bug HTTP 400 → 409 em race na venda (Poio).
- Bug V-R.5: Raspadinha esperava HTTP 400; contrato corrigido para HTTP 409.
- Rifa: fixture temporal de compra + reveal corrigida para respeitar a janela de reveal; asserções financeiras ajustadas ao comportamento real da compra rejeitada.
- Outros bugs e respectivas evidências estão discriminados nos relatórios individuais.

## Cobertura de testes atual

- Vitest: os relatórios individuais apresentam contagens de execuções em SHAs e suites diferentes; não existe neste documento uma soma global verificável sem risco de dupla contagem. Consultar os logs dos workflows no SHA de fecho de cada jogo.
- PostgreSQL integration: os relatórios registam execuções e suites distintas. Na Rifa, o passo PostgreSQL documenta 46/46 testes PASS, dos quais 5/5 são cenários específicos de concorrência Rifa. Não somar contagens de runs diferentes como se fossem uma única suite.
- Playwright E2E: 317 PASS (contagem global indicada no fecho consolidado das auditorias).
- Concorrência PostgreSQL: 25 cenários PASS no total (5 + 9 + 6 + 5), conforme matriz consolidada acima.

## Pendências fora dos jogos

### Bloqueantes (aguardam credenciais manuais)

- Item K — Vercel → Neon mapping:
  - `VERCEL_TOKEN` expirado/404.
  - Necessários: novo `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` e `VERCEL_ORG_ID`.
  - Impacto: bloqueia a aplicação da migration na Neon através do fluxo previsto.
- Migration `20261218000000_add_exceptional_refund_state_and_history`:
  - Commitada no repositório em `215c6740de89f92264bbbdec8465a1b13d1b4394`.
  - Não aplicada em produção/Neon.
  - Aguarda resolução do Item K e autorização expressa. Não aplicar durante esta consolidação.

### Deferrals MÉDIA (documentados em TODO.md e nos relatórios individuais)

- Cada jogo mantém entre 5 e 10 deferrals MÉDIA, com detalhe e justificação no respectivo relatório e em `TODO.md`.
- Temas transversais ou recorrentes incluem idempotência de criação, recibos POS/fiscais, notificações e retry/outbox, MFA, CSRF/CORS, exposição de PII e testes XSS.
- Um deferral não é um PASS: permanece uma lacuna conhecida, com severidade e decisão documentadas.

### Decisões conscientes

- Stripe refunds permanecem bloqueados por design (fail-closed) até existir prova completa de compensação financeira atómica e idempotente.
- Tech debt de peer dependency `@hookform/resolvers` permanece documentada; não foi tratada como falha funcional dos jogos.

## Configuração pendente

- A opção de System Environment Variables no Vercel não está activada.
- `VERCEL_PROJECT_ID` e `VERCEL_ORG_ID` ainda não foram adicionados aos GitHub Secrets.
- O `VERCEL_TOKEN` actual está expirado/retorna 404; requer substituição manual.

## Próximos passos sugeridos

1. Concluir a jornada E2E completa da plataforma (em curso).
2. Desbloquear o Item K através da configuração manual das credenciais Vercel necessárias.
3. Aplicar a migration na Neon apenas após Item K resolvido e autorização expressa.
4. Fechar os deferrals MÉDIA por prioridade, mantendo evidência por SHA, workflow, job e testes.

## SHA de referência

HEAD de referência para esta consolidação: `b3b9fd6e64f4a45fabd148ec1a8507064b28c3ff`.

Este SHA é o fecho da auditoria Rifa e a referência indicada para a consolidação. Os SHAs de fecho dos outros jogos constam da tabela acima.
