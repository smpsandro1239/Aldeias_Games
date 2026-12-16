# AUTO-PROMPT-022 — Fase 2: Aldeia Admin

## Autorização e execução
Executar autonomamente a Fase 2, sem pedir autorização intermédia.
- Repositório `smpsandro1239/Aldeias_Games`; trabalhar directamente em `main`, sem branches/PRs.
- Ler README, TODO, PROGRESS, RISCOS, AGENTS/CONTRIBUTING existentes e documentação relevante antes de alterar.
- Usar GitHub Actions como executor sempre que adequado.
- Reportar apenas evidência verificável: commit SHA, workflow run, jobs/gates e asserts.
- Em falha CI, identificar job, step e assert exactos; classificar fixture/teste/código/ambiente; corrigir causa demonstrada e repetir.
- Não transformar implementação normal em bloqueio. Parar apenas perante falha não-trivial, risco de dados/produção ou requisito genuinamente fora do âmbito.
- Não executar operações em Neon/produção nem alterar secrets.
- `prisma/schema.prisma` é fonte de verdade; `prisma/schema.postgres.prisma` é gerado e gitignored. Nunca usar `git add -f` nesse ficheiro.

## Prova de entrada — Fase 1 fechada
HEAD de prova: [`27061c734792d53088ef31b5973a14bb835d4009`](https://github.com/smpsandro1239/Aldeias_Games/commit/27061c734792d53088ef31b5973a14bb835d4009). CI [#48249619894](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48249619894) success.
- A2a wallet: 6/6 PASS.
- A2b Stripe: BLOCKED, falta `STRIPE_SECRET_KEY`.
- A3-A8 Poio: 13/13 PASS.
- A4 Rifa: 11/11 PASS.
- A5 Raspadinha: 4/4 PASS.
- A6 Euromilhões: 4/4 describes PASS.
- Vitest: 659 passed, 4 skipped; Playwright: 193 passed; build, typecheck, lint e gates PostgreSQL verdes.
- Relatório: `FLOW-JOGADOR.md`.

## Objectivo
Auditar e provar o fluxo de ponta a ponta da persona Aldeia Admin, cobrindo 9 áreas e 26 passos. Reutilizar fixtures/helpers determinísticos da Fase 1, evitando duplicação.

## Plano — 26 passos

### B1 — Login admin + dashboard
1. Login como admin da Aldeia A.
2. Validar sessão, papel e associação ao tenant.
3. Abrir dashboard e validar dados limitados à Aldeia A.

### B2 — Criar evento
4. Criar evento válido na Aldeia A.
5. Validar persistência, estado, datas e associação ao tenant.
6. Validar payload inválido e acesso cross-tenant.

### B3 — Criar jogo (4 tipos)
7. Criar Poio da Vaca.
8. Criar Rifa/Tombola.
9. Criar Raspadinha.
10. Criar Euromilhões.
11. Validar preço em cêntimos, stock/configuração e ligação ao evento.
12. Validar que admin B não consegue gerir jogos da Aldeia A.

### B4 — Gerir vendedores
13. Criar/associar vendedor à Aldeia A.
14. Consultar e actualizar dados/estado do vendedor.
15. Validar permissões e isolamento entre aldeias.

### B5 — Aprovar carregamentos
16. Consultar pedidos pendentes.
17. Aprovar carregamento válido e verificar saldo + Ledger.
18. Impedir duplicação e validar idempotência.
19. Validar que admin B não consegue aprovar pedidos da Aldeia A.

### B6 — Fechar + sortear
20. Fechar jogo/grelha pelo endpoint correcto.
21. Executar sorteio determinístico ou com provider externo simulado.
22. Verificar estado, vencedor, saldo e transacção sem dupla conversão.

### B7 — Entregar prémio
23. Registar entrega com autorização e tenant correctos.
24. Validar histórico/audit log e impedir entrega duplicada ou mutação financeira indevida.

### B8 — Analytics + SAF-T
25. Validar agregações financeiras por tenant e exportação SAF-T, limites de datas, totais e ausência de dados de outra aldeia.

### B9 — Audit log + RGPD
26. Validar registo auditável das operações administrativas e controlos RGPD relevantes: acesso, minimização e isolamento tenant-aware.

## Regras de implementação/teste
1. Mapear handlers, páginas, permissões e testes existentes; confirmar contratos reais antes de escrever specs.
2. Para cada área, produzir testes de integração/API e Playwright quando a UI acrescentar cobertura real; evitar E2E redundante.
3. Fixtures isoladas e determinísticas: Aldeia A/B, admin A/B, vendedor A/B e jogador; usar inteiros em cêntimos.
4. Cobrir positivos, negativos, idempotência, concorrência quando relevante e cross-tenant 403.
5. Verificar saldo e Ledger na mesma operação; nenhuma alteração de saldo sem transacção contabilística correspondente.
6. Reutilizar helpers de DB/autenticação sem contornar guards de produção.
7. Não forçar sorteios em produção; em testes, simular API oficial ou usar fixtures controladas.
8. Não modificar landing page nem funcionalidades fora da Fase 2, salvo dependência comprovada.
9. Manter `FLOW-ADMIN.md`, `TODO.md`, `PROGRESS.md` e `RISCOS.md` actualizados segundo as convenções existentes.

## Gates de fecho
- Os 26 passos têm estado PASS/BLOCKED/FAIL explícito e evidência associada.
- Todos os passos testáveis passam; bloqueios externos identificados por dependência concreta.
- Cross-tenant negativo comprovado nas APIs administrativas relevantes.
- Saldo, Ledger, transacções e audit log consistentes.
- Typecheck, lint, Vitest, build e Playwright verdes no mesmo SHA.
- Gates PostgreSQL migration/seed verdes quando houver impacto em schema/migrations.
- Criar `FLOW-ADMIN.md` com sumário, matriz B1–B9, evidência, limitações e riscos residuais.
- Só declarar Fase 2 FECHADA depois dos gates aplicáveis estarem verdes.

## Formato de reporte
Por marco: passos PASS, commit link, workflow run link e gates.
Em falha: assert exacto, ficheiro/linha, causa demonstrada, classificação e fix/re-run.
No final: estado dos 26 passos, contagem PASS/BLOCKED/FAIL, SHA final e links de evidência.

**Iniciar por B1:** ler documentação e inventariar o fluxo admin existente; prosseguir automaticamente por B9 e gates finais.
