# Mapa de auditoria multi-tenant — participações

Data da revisão: 03/12/2026  
Base revista: `main`, após `642fb7d1c53aaf3793dff8124e67c11f71353854`.  
Âmbito: fronteiras HTTP sob `src/app/api/participacoes/` e handlers partilhados em `_lib/`.

> Esta é uma auditoria estática. As classificações P0/P1 abaixo são achados para validação por testes E2E; não representam ainda uma exploração reproduzida. A matriz não substitui os testes de regressão multi-tenant.

## Resumo executivo

Foram identificados três candidatos P0 no endpoint dinâmico `[id]`:

- **RGPD-001 — CRÍTICA / P0-rgpd:** `GET /api/participacoes/[id]` carrega uma participação por ID e devolve dados do utilizador (incluindo email e telefone) sem validar a aldeia do recurso para perfis administrativos/vendedores. Um utilizador autenticado com perfil diferente de `user` não passa pela verificação de propriedade restrita a `role === 'user'`.
- **P0-multi-tenant:** `PUT /api/participacoes/[id]` autoriza por permissões sem `aldeiaId`; a validação de âmbito da aldeia só ocorre no ramo `premioEntregue`, não nas alterações a `estadoPagamento` ou `revelado`.
- **P0-multi-tenant:** `DELETE /api/participacoes/[id]` verifica `MANAGE_ALDEIA` sem `aldeiaId` e apaga por ID sem carregar/verificar a aldeia proprietária.

Foi ainda identificado **P1 em `POST /api/participacoes/verificar`**: a permissão é resolvida sem `aldeiaId`, a procura do hash é global e a resposta inclui dados da participação e do cliente, sem validar que a aldeia pertence ao utilizador.

A excepção global `super_admin` deve permanecer explícita e documentada. Não se deve inferir que qualquer papel administrativo local tem acesso global.

## Matriz de endpoints

| Handler/Endpoint | Valida aldeia? | Método | Candidato P0? |
|---|---|---|---|
| `GET /api/participacoes/[id]` | Não. Só restringe utilizadores com `role === 'user'` à própria participação; não compara `jogo.evento.aldeiaId` com a aldeia do actor. | `participacao.findUnique({ where: { id } })`; inclui `jogo.evento.aldeia` e `user.email/telefone`; sem `requirePermission`. | **SIM — RGPD-001, CRÍTICA (P0-rgpd)** |
| `PUT /api/participacoes/[id]` | Parcial. `aldeiaScopeDenied` só é chamado no ramo `premioEntregue`; não protege `estadoPagamento` nem `revelado`. | `requireAnyOfPermissions(user.id, ['MANAGE_ALDEIA','EXECUTE_VENDA'])` sem `aldeiaId`; depois `findUnique({ where: { id } })`. | **SIM — P0-multi-tenant** |
| `DELETE /api/participacoes/[id]` | Não. Não carrega jogo/evento/aldeia nem verifica tenant antes de apagar. | `requirePermission(user.id, 'MANAGE_ALDEIA')` sem `aldeiaId`; `participacao.delete({ where: { id } })`. | **SIM — P0-multi-tenant** |
| `POST /api/participacoes/verificar` | Não. Pesquisa hash globalmente e não compara aldeia do jogo com aldeia do actor. | `requireAnyOfPermissions(...)` sem `aldeiaId`; `findFirst({ OR: [{ hashRaspe }, { hashParticipacao }] })`. | Não — **P1**, exposição de dados/resultado entre tenants a validar |
| `POST /api/participacoes/[id]/claim-premio` | Parcial, por operação. Para `cofre` e `pagar_cliente`, compara `participacao.jogo.evento.aldeiaId` com `user.aldeiaId`, excepto `super_admin`. Outras opções de claim seguem regras próprias de ownership/fluxo. | `participacao.findUnique({ where: { id } })`; inclui aldeia do evento; validação explícita no ramo sensível. | Não identificado no âmbito revisto; preservar |
| `POST /api/participacoes/[id]/revelar` | Ownership individual: exige `participacao.userId === user.id`. | `participacao.findUnique({ where: { id } })`; compara proprietário antes do update. | Não identificado; preservar |
| `GET /api/participacoes/[id]/prova` | Não aplica isolamento por aldeia. O endpoint permite acesso anónimo e está tratado como prova pública intencional. | `participacao.findUnique({ where: { id } })`; `isPublic = !user`; acesso público aceite pelo desenho actual. | Não classificado como falha nesta alteração; não tocar sem rever o contrato público |
| `POST /api/participacoes` | Sim, para vendedor e `aldeia_admin`: compara `jogo.evento.aldeiaId` com `user.aldeiaId` antes da transacção. | `jogo.findUnique({ where: { id: data.jogoId }, include: { evento: true } })`; verificações de tenant antes da criação. | Não identificado no fluxo revisto |
| `GET /api/participacoes` | Sim, por filtros/ramificações de papel. Admin de aldeia é limitado à própria aldeia; vendedor às vendas aplicáveis; utilizador comum às próprias participações. | Consultas por jogos/eventos e filtros de actor; sem uma autorização única por ID. | Não identificado no fluxo revisto |

## Snippets de código relevantes

### RGPD-001 — GET por ID sem validação do tenant

Em `src/app/api/participacoes/[id]/route.ts`:

```ts
const participacao = await prisma.participacao.findUnique({
  where: { id },
  include: {
    jogo: { include: { evento: { include: { aldeia: true } } } },
    user: {
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        role: true,
        fotoUrl: true,
        createdAt: true,
        updatedAt: true,
      },
    },
  },
});

if (user.role === 'user' && participacao.userId !== user.id) {
  return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
}
```

O recurso já contém a cadeia jogo → evento → aldeia, mas a rota não a usa para autorizar. A resposta `{ data: participacao }` inclui os campos pessoais seleccionados. A exposição cross-tenant de PII é registada como **RGPD-001, severidade CRÍTICA**, com referência ao princípio de segurança do tratamento do Art. 32 RGPD. A qualificação jurídica final e eventuais obrigações de notificação dependem de avaliação do responsável pelo tratamento e do contexto real; não são determinadas apenas por esta revisão estática.

### PUT — validação parcial

```ts
const denied = await requireAnyOfPermissions(
  user.id, ['MANAGE_ALDEIA', 'EXECUTE_VENDA']
);
if (denied) return denied;

const participacao = await prisma.participacao.findUnique({
  where: { id },
  include: { jogo: { select: { evento: { select: { aldeiaId: true } } } } },
});

// aldeiaScopeDenied só é aplicado dentro do ramo premioEntregue.
```

### DELETE — autorização sem tenant

```ts
const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
if (denied) return denied;

await prisma.participacao.delete({ where: { id } });
```

### Verificação por hash — P1

```ts
const denied = await requireAnyOfPermissions(
  user.id, ['MANAGE_ALDEIA', 'EXECUTE_VENDA']
);
if (denied) return denied;

const participacao = await prisma.participacao.findFirst({
  where: { OR: [{ hashRaspe: hash }, { hashParticipacao: hash }] },
  include: { jogo: { include: { evento: { include: { aldeia: true } } } }, ... },
});
```

A rota devolve, entre outros campos, cliente, telefone/email, jogo, valor pago, resultado e aldeia. A autorização deve ser limitada ao tenant antes de devolver os dados.

## Handlers partilhados em `_lib/`

| Ficheiro | Responsabilidade observada | Fronteira de autenticação? |
|---|---|---|
| `euromilhoes.ts` | Validação de números/grelha; leituras por `jogoId`; em transacção, grelha é consultada por `{ id, jogoId }`. | Não |
| `poio.ts` | Normalização/validação de coordenadas e ocupação dentro do jogo. | Não |
| `raspadinha.ts` | Preparação/validação do jogo e operações transaccionais. | Não |
| `rifa.ts` | Validação de números e unicidade por `jogoId`. | Não |
| `index.ts` | Registo e despacho para handlers por tipo de jogo. | Não |
| `types.ts` | Contratos TypeScript dos dados e de `GameHandler`. | Não |

Os ficheiros `_lib/*.ts` são lógica interna de domínio, não fronteiras HTTP de autenticação/autorização. Não devem ser alterados para corrigir estes achados; a validação de tenant pertence às rotas que recebem o pedido e identificam o actor.

## Semântica de permissões e excepção global

`requirePermission` e `requireAnyOfPermissions` aceitam `aldeiaId` opcional e delegam em `resolvePermissions(userId, aldeiaId)`. Quando o argumento é omitido, a resolução não carrega papéis atribuídos a aldeias. A autorização por capacidade não substitui a autorização sobre o recurso concreto: após obter a participação por ID, a rota tem de validar a aldeia proprietária.

A função actualmente existente em `src/lib/rbac/aldeia-scope.ts` chama-se `aldeiaScopeDenied` (não `requireAldeiaAccess`). Define explicitamente que `super_admin` pode aceder a qualquer aldeia e que os restantes actores só podem aceder à sua própria aldeia. O fix deve reutilizar este contrato/padrão existente, ou um wrapper equivalente, sem inventar uma API que não exista no repositório.

## Plano de validação

1. Adicionar testes E2E negativos antes do fix para demonstrar os acessos cross-tenant.
2. Confirmar que os únicos testes falhados no commit de caracterização são os novos cenários negativos; controlos positivos e restante CI devem permanecer verdes.
3. Aplicar o controlo de tenant nas rotas GET/PUT/DELETE por ID e na verificação por hash, mantendo a excepção explícita de `super_admin`.
4. Reexecutar a matriz de controlos positivos/negativos e cobrir Poio, Rifa, Raspadinha e Euromilhões.
5. Actualizar `docs/audit/RISCOS.md` com evidência dos testes e estados finais.

**Estado:** achados estáticos registados; ainda sem testes E2E de reprodução, sem correcção funcional e sem encerramento de AUDIT-MT-001/RGPD-001.
