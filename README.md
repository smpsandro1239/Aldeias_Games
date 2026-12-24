<!--
README do Aldeias Games.
Manter este documento factual: distinguir implementação, validação CI e operações ainda pendentes.
Não usar métricas, screenshots ou garantias sem evidência verificável.
-->

<div align="center">

![Aldeias Games — Jogue pela sua aldeia](docs/assets/readme/hero-banner.svg)

# 🏡 Aldeias Games

### Jogue pela sua aldeia. Com transparência.

**Uma plataforma digital para iniciativas comunitárias de angariação de fundos.**

[![CI](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/ci.yml)
[![Security Audit](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/security-audit.yml/badge.svg?branch=main)](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/security-audit.yml)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-6.19.3-2D3748?logo=prisma&logoColor=white)
![Estado](https://img.shields.io/badge/estado-pr%C3%A9--comercial-orange)

[Aplicação publicada](https://aldeiasgame.vercel.app/) · [Documentação da API](https://aldeiasgame.vercel.app/docs) · [Issues](https://github.com/smpsandro1239/Aldeias_Games/issues)

<br />

> 🇵🇹 **Tecnologia ao serviço das comunidades locais.**
>
> Aldeias, escolas, associações e coletividades podem organizar iniciativas digitais
> e envolver a sua comunidade em torno de causas e projetos locais.

</div>

---

## ✨ O projeto

O **Aldeias Games** é uma aplicação SaaS multi-tenant concebida para apoiar iniciativas comunitárias de angariação de fundos através de jogos digitais.

A plataforma reúne ferramentas para configurar eventos e jogos, gerir participações, acompanhar operações e consultar informação financeira e operacional. O acesso aos dados é sujeito a controlos de autorização por organização.

<div align="center">

| 🏘️ Comunidade | 🎟️ Participação | 📊 Operação | 🔎 Verificabilidade |
|:---:|:---:|:---:|:---:|
| Iniciativas locais | Jogos digitais | Gestão de eventos e movimentos | Evidência e mecanismos de verificação |

</div>

> **Estado do produto: pré-comercial / beta técnico.** A aplicação estar publicada não significa que esteja autorizada a receber utilizadores ou pagamentos reais. Existem validações operacionais, de deployment, reconciliação e integrações externas ainda pendentes. Consulta [Riscos e bloqueios operacionais](docs/audit/RISCOS.md).

## 🎮 Modalidades de jogo

O código inclui fluxos para quatro modalidades. As regras, os resultados e os mecanismos de sorteio não são iguais entre si.

<div align="center">

![Ilustrações das quatro modalidades](docs/assets/readme/modalidades.svg)

</div>

| Modalidade | Resumo |
|---|---|
| **Poio da Vaca** | Participação através de posições num campo ou tabuleiro; pode envolver um processo de sorteio físico. |
| **Rifa** | Participação através de números, de acordo com a configuração do evento. |
| **Raspadinha** | Experiência digital de revelação de símbolos e resultado, com lógica própria. |
| **Euromilhões** | Participação através de grelhas numéricas; o modo e a origem do resultado dependem da configuração. |

**Nota de transparência:** não se deve assumir que todas as modalidades usam commit-reveal ou que oferecem o mesmo nível de verificabilidade. O fluxo criptográfico documentado permite verificar o compromisso e a revelação nos contextos em que é aplicado; não prova, por si só, que a seed foi escolhida antes das vendas nem substitui controlos operacionais ou validação legal. Consulta [Análise dos jogos](ANALISE_JOGOS.md).

## 🧭 Como se organiza a solução

O diagrama seguinte é uma representação conceptual das principais áreas técnicas, não um mapa exaustivo de todos os serviços ou dependências.

```mermaid
flowchart TB
    B["Browser / React UI"] --> NEXT["Next.js App Router"]
    NEXT --> PAGES["Páginas e componentes"]
    NEXT --> ROUTES["Route Handlers /api"]
    ROUTES --> AUTH["Autenticação, CSRF e MFA"]
    ROUTES --> RBAC["RBAC e âmbito da aldeia"]
    ROUTES --> DOMAIN["Módulos de domínio"]
    DOMAIN --> PRISMA["Prisma Client"]
    PRISMA --> DB[("SQLite local / PostgreSQL deployment")]
    DOMAIN <--> PAY["Stripe / MB WAY"]
```

A arquitectura observada é um **monólito modular**: interface, Route Handlers e módulos de domínio coexistem no mesmo projecto Next.js. O schema versionado usa SQLite para desenvolvimento e testes; um script gera `prisma/schema.postgres.prisma` para PostgreSQL no contexto de deployment. O diagrama representa dependências lógicas, não a topologia física da infraestrutura. Consulta [Arquitectura da aplicação](docs/ARCHITECTURE.md).

## 🛠️ Tecnologias

<div align="center">

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-6.19.3-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-4-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI-2088FF?logo=githubactions&logoColor=white)

</div>

| Área | Tecnologia / configuração |
|---|---|
| Aplicação | Next.js 16 (App Router), React 19 |
| Linguagem | TypeScript |
| Interface | Tailwind CSS 4, Radix UI / shadcn |
| Dados | Prisma 6.19.3 |
| Desenvolvimento local | SQLite |
| PostgreSQL | Schema derivado para PostgreSQL 16; deployment previsto em Neon |
| Testes | Vitest e Playwright |
| Integração contínua | GitHub Actions |
| Deployment configurado | Vercel |

## 🔐 Segurança, integridade e transparência

A segurança é tratada como um conjunto de controlos técnicos e operacionais. Entre os mecanismos existentes no código e documentados encontram-se:

- **Separação multi-tenant:** controlos de acesso por organização nas áreas revistas.
- **Autenticação e autorização:** validação de identidade e permissões nas rotas protegidas.
- **Operações financeiras:** transações, verificações condicionais e mecanismos de idempotência em fluxos específicos.
- **Rastreabilidade:** registos de movimentos financeiros e trilhos de auditoria em áreas suportadas.
- **Webhooks:** mecanismos de deduplicação e controlo de concorrência para eventos de pagamento.
- **Sorteios:** mecanismos criptográficos de compromisso e revelação nas modalidades/fluxos compatíveis.

Estas descrições não equivalem a uma certificação, auditoria independente, garantia de invulnerabilidade ou declaração de conformidade legal. A cobertura varia por endpoint e modalidade.

### ⚠️ Limitações e operações por concluir

A documentação de riscos regista, entre outros pontos:

- Testes end-to-end reais de Stripe e MB WAY dependentes de credenciais de sandbox.
- Reconciliação de dados históricos na base de dados de produção ainda por executar e rever.
- Preparação e validação operacional de uma base PostgreSQL nova, incluindo o runbook de migrations.
- Confirmação do deployment dos controlos de proteção de dados e execução de testes controlados antes de qualquer utilização com dados reais.
- Findings de dependências acompanhados no relatório de auditoria; findings adiados não são vulnerabilidades corrigidas.

Consulta sempre o registo atualizado em **[docs/audit/RISCOS.md](docs/audit/RISCOS.md)** antes de interpretar o estado de prontidão do produto.

## 🚀 Executar localmente

### Requisitos

- Node.js 22 (a CI fixa a versão 22.22.2).
- npm.
- Git.

### Instalação

```bash
git clone https://github.com/smpsandro1239/Aldeias_Games.git
cd Aldeias_Games
npm ci
cp .env.example .env
```

Define um `JWT_SECRET` local forte e revê as restantes variáveis de ambiente antes de iniciar.

### Preparar a base de dados local e iniciar

```bash
npx prisma db push
npm run dev
```

O ficheiro `.env.example` configura SQLite para desenvolvimento local. Estes comandos **não** são um procedimento de migração ou preparação da base PostgreSQL de produção. Não reutilizes credenciais de produção em ambiente local.

### Comandos úteis

| Comando | Finalidade |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm run lint` | Análise ESLint |
| `npm run typecheck` | Verificação TypeScript |
| `npm test` | Testes Vitest |
| `npm run test:e2e` | Testes Playwright |
| `npm run db:generate` | Gerar Prisma Client |

## 🧪 Qualidade e estado de validação

Os badges no topo acompanham os workflows associados à branch `main`. Para consultar o resultado de uma execução específica, abre o workflow correspondente; um badge não substitui a leitura dos logs e artefactos.

O commit de referência da estabilização técnica documentada é `d7d2dc7ec4ccd115148f07da779ae6ee182bfdf8`. Nesse SHA, os quatro workflows de validação associados ao push reportaram conclusão `success`. Esta evidência é histórica e não deve ser interpretada como prova de que o HEAD actual, o deployment ou as integrações externas estão validados.

- [Histórico de CI](https://github.com/smpsandro1239/Aldeias_Games/actions)
- [Security Audit](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/security-audit.yml)
- [Issues e trabalho em aberto](https://github.com/smpsandro1239/Aldeias_Games/issues)

## 🖼️ Evidências de QA (Bloco 03)

Capturas de ecrã preservadas em [`qa-evidence/BLOCK-03/`](qa-evidence/BLOCK-03/). As imagens abaixo são uma amostra; os ficheiros de evidência completos incluem metadados, logs de consola e HAR quando disponíveis.

### Login e navegação

![Login](qa-evidence/BLOCK-03/AG-QA-025/AG-QA-025_login.png)
![Dashboard vendedor](qa-evidence/BLOCK-03/AG-QA-026/20261223_0105_desktop_vendedor-dashboard.png)

### Painel administrativo

![Dashboard admin](qa-evidence/BLOCK-03/AG-QA-027/AG-QA-027_20261223_1003_attempt1_admindashboard.png)

### Gestão de membros (AG-QA-029)

![Membros antes](qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1301_membros_before.png)
![Membros depois](qa-evidence/BLOCK-03/AG-QA-029/AG-QA-029_20261224_1302_membros_after.png)

### Alteração de função (AG-QA-030)

![Role antes](qa-evidence/BLOCK-03/AG-QA-030/20261223_1800_desktop_before.png)

## 📚 Documentação técnica

| Documento | Conteúdo |
|---|---|
| [Riscos e bloqueios](docs/audit/RISCOS.md) | Riscos conhecidos, estado e condições operacionais |
| [Mapa multi-tenant](docs/audit/MULTI-TENANT-MAP.md) | Fronteiras e controlos de isolamento |
| [Auditoria das migrations](docs/audit/MIGRATIONS-AUDIT.md) | Evidência e análise das migrations |
| [Runbook PostgreSQL](docs/audit/MIGRATIONS-RUNBOOK.md) | Procedimento de preparação e validação |
| [Runbook AG-004](docs/audit/AG004-RUNBOOK.md) | Reconciliação de contadores históricos |
| [Política de seed e ledger](docs/audit/SEED-LEDGER.md) | Correspondência entre saldos iniciais e movimentos |
| [Análise dos jogos](ANALISE_JOGOS.md) | Mecânicas e limitações das modalidades |
| [OpenAPI](docs/openapi.yaml) | Especificação da API |
| [Guia do projecto](AGENTS.md) | Orientações técnicas e operacionais |

**API interactiva:** [aldeiasgame.vercel.app/docs](https://aldeiasgame.vercel.app/docs). A disponibilidade depende do deployment e dos recursos externos carregados pela página.

## 🤝 Contribuir

A documentação de onboarding e contribuição está em preparação. Antes de propor alterações:

1. Lê o [AGENTS.md](AGENTS.md) e a documentação relevante.
2. Confirma o comportamento actual no código e nos testes.
3. Não assumes que uma integração, endpoint ou procedimento está disponível apenas por estar descrito numa proposta.
4. Regista limitações e evidências; não declares validações sem resultados reproduzíveis.

## 📄 Licença

O `package.json` declara metadados de licença MIT, mas não foi localizado um ficheiro `LICENSE` na raiz do repositório no commit de referência. A publicação do texto legal da licença deve ser confirmada antes de tratar a licença como formalmente disponibilizada.

---

<div align="center">

**Feito em Portugal 🇵🇹**

<sub>Aldeias Games · Projeto em fase pré-comercial · Informação técnica sujeita a evolução</sub>

</div>
