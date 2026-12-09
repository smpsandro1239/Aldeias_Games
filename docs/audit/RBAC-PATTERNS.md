# Padrões RBAC para endpoints multi-tenant

## RBAC-001 — Autorização funcional não substitui isolamento de tenant

**Regra normativa de auditoria:**

```text
Autorização funcional ≠ Isolamento de tenant
```

`requirePermission(...)` responde apenas se o utilizador tem capacidade para executar a operação. Não prova que o recurso pertence ao âmbito/tenant autorizado.

Da mesma forma, `requireAnyOfPermissions(...)` não é, isoladamente, um mecanismo de isolamento multi-tenant.

Toda a operação sobre um recurso pertencente a uma aldeia exige, de forma independente e nesta ordem:

1. **Âmbito/tenant:** provar que o recurso pertence a uma aldeia a que o actor pode aceder.
2. **Capacidade/permissão:** provar que o actor pode executar a operação nessa aldeia.

O controlo funcional deve receber o `aldeiaId` já validado, para resolver permissões scoped:

```ts
const tenantDenied = await requireAldeiaAccess(userId, aldeiaId)
if (tenantDenied) return tenantDenied

const permissionDenied = await requirePermission(
  userId,
  'MANAGE_ALDEIA',
  aldeiaId
)
if (permissionDenied) return permissionDenied
```

Para recursos carregados por ID, obter primeiro a aldeia proprietária a partir do próprio registo e validar esse tenant; nunca confiar num `aldeiaId` fornecido pelo cliente como prova de ownership. Em operações mutáveis, repetir a condição de tenant no claim/update condicional dentro da transacção sempre que o modelo o permita, para proteger contra TOCTOU.

**Excepção:** o acesso global de `super_admin`/`SUPER_ADMIN` é deliberado e tem de permanecer explícito. Não alargar essa excepção a `aldeia_admin` sem atribuição/âmbito válido.

**Aplicação de auditoria:** classificar como falha de isolamento qualquer handler que use apenas `requirePermission` ou `requireAnyOfPermissions` sem validar separadamente o tenant do recurso. A presença de uma permissão global não elimina esta obrigação.

---


## Regra obrigatória

Em endpoints cuja URL identifica uma aldeia (`/api/aldeias/[id]`, `/api/aldeia/[aldeiaId]`), separar sempre duas decisões:

1. **Âmbito do tenant:** o utilizador tem um papel atribuído à aldeia pedida, ou é SUPER_ADMIN?
2. **Capacidade funcional:** o utilizador tem a permissão necessária para executar a operação nessa aldeia?

Aplicar os dois guards, nesta ordem:

```ts
const tenantDenied = await requireAldeiaAccess(user.userId, aldeiaId)
if (tenantDenied) return tenantDenied

const permissionDenied = await requirePermission(
  user.userId,
  'MANAGE_ALDEIA',
  aldeiaId
)
if (permissionDenied) return permissionDenied
```

Manter o `aldeiaId` no terceiro argumento de `requirePermission`: é necessário para carregar as atribuições `UserAldeiaRole` scoped.

## Anti-pattern proibido

Não usar isoladamente:

```ts
await requirePermission(userId, 'MANAGE_ALDEIA', aldeiaId)
```

O resolver RBAC agrega permissões herdadas de `UserGlobalRole` e `UserAldeiaRole`. Uma permissão global pode satisfazer o controlo funcional sem provar que o utilizador pertence ao tenant pedido.

## Excepção

`SUPER_ADMIN` tem acesso transversal deliberado. `requireAldeiaAccess` reconhece o papel legado `user.role === 'super_admin'` e o papel global `SUPER_ADMIN`.

## Referência e regressão

- Implementação de referência: `src/app/api/aldeias/[id]/pending-changes/route.ts`.
- Guard de âmbito: `src/lib/auth/requireAldeiaAccess.ts`.
- Resolução de permissões: `src/lib/rbac/resolvePermissions.ts`.
- Invariant: `src/lib/__tests__/no-cross-tenant-access.test.ts`, que mapeia handlers exportados directamente e aliases como `export { updateAldeia as PATCH }`.
- E2E: `e2e/p0-tenant-isolation-admin.spec.ts`.

Qualquer novo endpoint com identificador de aldeia na URL deve preservar esta separação. Excepções públicas têm de ser explícitas, documentadas e validadas no próprio handler.