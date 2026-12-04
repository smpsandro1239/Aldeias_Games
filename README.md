# Aldeias Games

[![CI](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/ci.yml)
[![Security Audit](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/security-audit.yml/badge.svg?branch=main)](https://github.com/smpsandro1239/Aldeias_Games/actions/workflows/security-audit.yml)
![Node.js 22.22.2](https://img.shields.io/badge/Node.js-22.22.2-339933?logo=node.js)
![License metadata: MIT](https://img.shields.io/badge/package%20license-MIT-blue)

> **Estado:** pré-comercial. A estabilização técnica foi declarada fechada em 04/12/2026; isso não constitui autorização para comercialização. Consulte [riscos e bloqueios operacionais](docs/audit/RISCOS.md).

## O que é

Aldeias Games é uma aplicação SaaS multi-tenant para apoiar iniciativas de angariação de fundos de aldeias, escolas, associações e outras organizações comunitárias, através de jogos digitais.

As organizações configuram eventos e jogos; os participantes compram participações através dos fluxos disponibilizados pela aplicação; os operadores acompanham vendas, movimentos financeiros e resultados. Os dados e as operações são sujeitos a controlos de acesso por organização.

**Aplicação publicada:** [aldeiasgame.vercel.app](https://aldeiasgame.vercel.app/) — a disponibilidade do endereço não significa que esteja autorizada a receber utilizadores ou pagamentos reais.

## Jogos e transparência

O código inclui fluxos para Poio da Vaca, Rifa, Raspadinha e Euromilhões. Os mecanismos de sorteio e a sua auditabilidade variam por modalidade; consulte [ANALISE_JOGOS.md](ANALISE_JOGOS.md) e a documentação técnica antes de assumir equivalência entre os jogos.

O fluxo commit-reveal documentado permite verificar criptograficamente o compromisso e a revelação. Não prova, por si só, que a seed foi escolhida antes das vendas nem substitui controlos operacionais ou validação legal.

## Stack

| Área | Tecnologia verificada |
|---|---|
| Aplicação | Next.js 16 (App Router), React 19 |
| Linguagem | TypeScript |
| UI | Tailwind CSS 4, componentes Radix/shadcn |
| Dados | Prisma 6.19.3; SQLite no schema local e PostgreSQL no schema derivado |
| Base de dados de produção prevista | PostgreSQL 16 / Neon |
| Testes | Vitest, Playwright |
| CI | GitHub Actions |
| Deploy configurado | Vercel |

## Executar localmente

Requisitos: Node.js 22 (CI fixa 22.22.2), npm e Git.

```bash
git clone https://github.com/smpsandro1239/Aldeias_Games.git
cd Aldeias_Games
npm ci
cp .env.example .env
npx prisma db push && npm run dev
```

O `.env.example` usa SQLite local. Antes de iniciar, revê os valores de desenvolvimento e define pelo menos um `JWT_SECRET` local forte. Não reutilizes credenciais de produção. O comando acima prepara o schema SQLite de desenvolvimento; não o uses como procedimento de migração PostgreSQL/produção.

## Documentação e evidência

- [Mapa de riscos, known issues e bloqueios](docs/audit/RISCOS.md)
- [Mapa multi-tenant](docs/audit/MULTI-TENANT-MAP.md)
- [Auditoria das migrations](docs/audit/MIGRATIONS-AUDIT.md)
- [Runbook de migrations PostgreSQL](docs/audit/MIGRATIONS-RUNBOOK.md)
- [Runbook de reconciliação AG-004](docs/audit/AG004-RUNBOOK.md)
- [Política de seed e ledger](docs/audit/SEED-LEDGER.md)
- [Especificação OpenAPI](docs/openapi.yaml)
- [Interface interactiva da API](https://aldeiasgame.vercel.app/docs) — depende do deployment e dos recursos externos carregados pela página.

## Estado de validação

O commit de referência da estabilização é `d7d2dc7ec4ccd115148f07da779ae6ee182bfdf8`. Nesse SHA, os quatro workflows de validação associados ao push reportaram conclusão `success`. Os badges acima acompanham o estado corrente de `main`, que pode divergir desse commit.

A integração E2E real de Stripe e MB WAY permanece dependente de credenciais de sandbox e está registada em [RISCOS.md](docs/audit/RISCOS.md). A reconciliação da base de dados de produção e a confirmação do deployment dos controlos RGPD também são operações pendentes.

## Licença

O `package.json` declara metadados de licença MIT. Não foi localizado um ficheiro `LICENSE` na raiz do repositório no commit de referência; a publicação do texto legal da licença deve ser confirmada.

## Contribuir

A documentação de onboarding e contribuição está em preparação. Até ser publicada, consulta [AGENTS.md](AGENTS.md), os scripts em `package.json` e os workflows em `.github/workflows/`. Não assumes que um endpoint, integração ou procedimento está disponível sem confirmar a implementação.
