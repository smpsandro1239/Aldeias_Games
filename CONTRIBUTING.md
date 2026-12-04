# Contribuir para o Aldeias Games

Este documento descreve o fluxo de contribuição observado no repositório. As regras específicas de `AGENTS.md` prevalecem quando forem mais restritivas. O projecto está em estado pré-comercial: uma alteração aceite no código não equivale a autorização para disponibilizar funcionalidades a utilizadores ou processar pagamentos reais.

## 1. Antes de alterar código

1. Lê `README.md`, `AGENTS.md` e a documentação da área afectada.
2. Consulta `docs/audit/RISCOS.md` e os runbooks relevantes quando a alteração tocar em segurança, pagamentos, jogos, dados ou operações.
3. Confirma o estado de `main`, identifica o âmbito exacto e procura implementações/testes existentes antes de criar novos ficheiros ou abstrações.
4. Não assumas que um endpoint, integração, variável ou procedimento está activo só por aparecer na documentação. Confirma o handler, configuração e workflow actuais.
5. Se o requisito for ambíguo ou exigir decisão de produto, segurança, contabilidade ou operação, regista a questão em vez de inventar comportamento.

## 2. Requisitos de desenvolvimento

- Node.js 22; o workflow CI fixa Node.js 22.22.2.
- npm e Git.
- A instalação usa o lockfile: `npm ci`.
- Prisma e `@prisma/client` estão fixados em 6.19.3. Não actualizar a versão major nem remover o pin como parte de uma alteração não relacionada.
- Desenvolvimento e testes locais usam o schema SQLite em `prisma/schema.prisma`. O deployment PostgreSQL deriva `prisma/schema.postgres.prisma` através de `scripts/gen-postgres-schema.js`; o ficheiro derivado é gerado e não deve ser tratado como schema de origem.

## 3. Preparação local

No Windows PowerShell:

```powershell
git clone https://github.com/smpsandro1239/Aldeias_Games.git
Set-Location Aldeias_Games
npm ci
Copy-Item .env.example .env
```

No macOS/Linux:

```bash
git clone https://github.com/smpsandro1239/Aldeias_Games.git
cd Aldeias_Games
npm ci
cp .env.example .env
```

Revê o `.env` antes de iniciar. O exemplo usa SQLite local e contém placeholders que não são credenciais válidas. Define um `JWT_SECRET` local forte (mínimo 32 caracteres, sem reutilizar segredos de outros ambientes). Não copies segredos de produção para desenvolvimento, testes, issues ou logs.

Para iniciar o servidor de desenvolvimento:

```bash
npm run dev
```

O script usa Next.js com Webpack e escuta em `0.0.0.0`. Em Windows, o guia do projecto recomenda Webpack em vez de Turbopack.

## 4. Comandos disponíveis

Os comandos abaixo correspondem aos scripts declarados em `package.json`.

| Objectivo | Comando |
|---|---|
| Servidor de desenvolvimento | `npm run dev` |
| Build local | `npm run build` |
| Servir build | `npm run start` |
| ESLint | `npm run lint` |
| Aplicar correcções automáticas ESLint | `npm run lint:fix` |
| TypeScript | `npm run typecheck` |
| Verificar formatação | `npm run format:check` |
| Formatar ficheiros abrangidos | `npm run format` |
| Testes unitários | `npm test` |
| Testes unitários em watch | `npm run test:watch` |
| Cobertura | `npm run test:coverage` |
| Testes E2E | `npm run test:e2e` |
| E2E com interface Playwright | `npm run test:e2e:ui` |
| Gerar Prisma Client | `npm run db:generate` |
| Prisma Studio | `npm run db:studio` |
| Seed normal | `npm run db:seed` |
| Seed mínimo | `npm run db:seed:minimal` |
| Seed completo | `npm run db:seed:full` |
| Gerar OpenAPI | `npm run gen:openapi` |

`format` e `format:check` abrangem os padrões `src/**/*.{ts,tsx,js,jsx,json,css}`; não verificam automaticamente todos os ficheiros do repositório. O ESLint usa `eslint.config.mjs` e ignora `node_modules/`, `.next/` e `src/components/ui/`.

### Testes

- Vitest usa `vitest.config.ts`, ambiente jsdom, setup em `src/__tests__/setup.ts` e inclui `src/**/*.{test,spec}.{ts,tsx}`.
- Playwright usa `playwright.config.ts`, testes em `e2e/` e projecto Chromium. A configuração E2E arranca uma build com `next start`; prepara previamente a base de dados e fixtures, conforme o workflow CI.
- Não executar seeds destrutivos numa base com dados a preservar. Em particular, `seed-full.ts` apaga dados de várias tabelas e só deve ser usado numa base descartável e isolada.
- Quando a alteração tocar em PostgreSQL, migrations ou ledger, valida também o workflow `Migration & Seed Ledger Validation`; testes SQLite isolados não substituem essa validação.

## 5. Regras para alterações de dados

1. Altera `prisma/schema.prisma` como schema de origem.
2. Avalia compatibilidade SQLite/PostgreSQL e tipos provider-dependentes.
3. Gera o schema PostgreSQL com `node scripts/gen-postgres-schema.js` quando precisares de o validar.
4. Para alterações de produção, cria/actualiza migrations compatíveis e segue `docs/audit/MIGRATIONS-RUNBOOK.md`. Não substituas o procedimento de migrations por um `db push` improvisado.
5. Não uses `prisma db pull` para substituir o schema de referência nem `prisma migrate resolve` para contornar uma migration falhada.
6. Não alteres índices parciais, enums ou invariantes do ledger sem rever `MIGRATIONS-AUDIT.md`, `SEED-LEDGER.md` e os testes PostgreSQL.
7. Nunca executes `seed-full` numa base de dados de produção ou com dados que devam ser preservados.

A Neon descrita nos runbooks é descartável e está prevista a sua substituição antes da comercialização. Não interpretes isto como autorização para apagar ou modificar qualquer ambiente partilhado: exige autorização operacional explícita e um ponto de restauro confirmado.

## 6. Segurança, multi-tenancy e dinheiro

Qualquer alteração nestas áreas exige revisão dirigida:

- **Autenticação e sessão:** validação JWT, cookies, refresh rotation, MFA e revogação.
- **Autorização:** RBAC e permissões efectivas; uma role não substitui a validação do âmbito da aldeia.
- **Multi-tenant:** obtém a aldeia proprietária do recurso e valida o acesso antes de devolver ou alterar dados. Não confies em `aldeiaId`, `userId` ou identificadores sensíveis fornecidos pelo body quando devem vir da sessão.
- **CSRF e rate limiting:** confirma a aplicação real dos controlos em cada rota mutável. Não relaxes limites fora dos testes.
- **Operações financeiras:** mantém transacções atómicas, guardas condicionais, idempotência e referências únicas. Saldo e ledger têm de permanecer reconciliáveis.
- **Webhooks:** preserva fencing/lease token e compare-and-swap; não substituas a idempotência financeira por uma simples claim do evento.
- **Dados pessoais:** aplica minimização, autorização tenant-aware e não exponhas dados pessoais em logs, fixtures públicas ou artefactos.

Consulta `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/API.md` e `docs/audit/MULTI-TENANT-MAP.md`. Uma suite verde não prova que todas as rotas estão cobertas nem certifica o sistema para produção.

## 7. Estilo e qualidade

- Mantém o estilo existente e alterações focadas; evita refactors não relacionados.
- Prettier: ponto e vírgula, aspas duplas, 2 espaços, largura 100, LF e trailing commas ES5, conforme `.prettierrc`.
- Usa TypeScript com tipos explícitos adequados; não introduzas `any` para contornar erros.
- Não deixes `console.log` em código de produção; a regra ESLint permite `console.warn` e `console.error`.
- Não uses `var`; prefere `const` sempre que possível.
- Não uses `location` global sem `window`: a regra ESLint proíbe-a para evitar falhas SSR.
- Actualiza testes e documentação da área quando o comportamento, contrato ou operação mudar.
- Não adiciones dependências sem necessidade demonstrável; mantém Prisma 6.19.3 fixo e revê impacto no lockfile.

## 8. Verificação antes de integrar

Executa, no mínimo, os controlos adequados ao âmbito:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Para alterações de interface, navegação, autenticação ou fluxos completos, executa também:

```bash
npm run test:e2e
```

Para alterações ao schema, migrations, seeds ou ledger, executa os testes relevantes em PostgreSQL 16 e confirma o workflow correspondente. Regista comandos, resultados e limitações; não declares um teste aprovado se não foi executado.

O CI principal em `.github/workflows/ci.yml` inclui:
- ESLint;
- TypeScript typecheck;
- Vitest;
- build Next.js;
- preparação SQLite e fixtures E2E;
- Playwright Chromium;
- validação de migrations e seeds em PostgreSQL 16, incluindo diff sem DDL inesperado, ledger e índices.

O workflow `.github/workflows/security-audit.yml` executa `npm audit --audit-level=critical`, valida os workflows e publica artefactos de auditoria. O gate não bloqueia, por si só, findings HIGH/MODERATE; consulta os artefactos e issues relevantes. Um resultado SUCCESS não significa ausência de vulnerabilidades.

## 9. Commits e fluxo do repositório

- Antes de commit, confirma `git status` e revê o diff completo.
- Mantém cada commit focado numa alteração coerente.
- Usa mensagens no formato `type: descrição`, em português europeu, conforme `AGENTS.md` (por exemplo, `fix: validar âmbito da aldeia na consulta` ou `docs: actualizar runbook de migrations`).
- O guia do projecto determina commit e push para `main` no final de cada tarefa. Confirma sempre que essa instrução continua autorizada para a tarefa em curso; não cries branches, PRs ou merges como substituto silencioso do fluxo acordado.
- Depois do push, acompanha os workflows disparados para o SHA exacto. Distingue `success`, `failure`, `cancelled` e `in_progress`; não avances com base apenas no badge da branch.
- Se um workflow falhar, analisa o log e corrige a causa antes de declarar a tarefa concluída.
- Não afirmes que houve deploy, teste local ou validação externa sem evidência correspondente.

## 10. Checklist de contribuição

- [ ] Li `AGENTS.md` e a documentação relevante.
- [ ] Confirmei o comportamento actual no código, sem assumir funcionalidades.
- [ ] Mantive autenticação, autorização, isolamento e invariantes aplicáveis.
- [ ] Actualizei ou acrescentei testes adequados.
- [ ] Executei os controlos relevantes e registei os resultados reais.
- [ ] Revisei o diff, segredos, dados pessoais e ficheiros gerados.
- [ ] Actualizei documentação e riscos quando necessário.
- [ ] Confirmei o SHA e o resultado dos workflows aplicáveis.

## 11. Referências

- [README](README.md)
- [Guia de agentes e regras operacionais](AGENTS.md)
- [Arquitectura](docs/ARCHITECTURE.md)
- [Inventário e contratos da API](docs/API.md)
- [Modelo de dados](docs/DATABASE.md)
- [Controlos e riscos de segurança](docs/SECURITY.md)
- [Riscos conhecidos](docs/audit/RISCOS.md)
- [Auditoria de migrations](docs/audit/MIGRATIONS-AUDIT.md)
- [Runbook PostgreSQL](docs/audit/MIGRATIONS-RUNBOOK.md)
- [Ledger dos seeds](docs/audit/SEED-LEDGER.md)
