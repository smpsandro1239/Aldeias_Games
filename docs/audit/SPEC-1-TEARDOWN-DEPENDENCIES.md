# SPEC 1 — Mapa de dependências de User e teardown

Data da verificação: 09/12/2026  
Schema inspeccionado: `prisma/schema.prisma` no commit `03b32b09b87322ae85f134524b817e0de986a815`.  
Fonte de verdade: `prisma/schema.prisma`. Este levantamento é estático e identifica relações declaradas no Prisma; não afirma que existam linhas em todas as tabelas.

## 1. Relações explícitas que referenciam `users.id`

| Modelo dependente | Campo FK | Obrigatória? | onDelete |
|---|---|---:|---|
| UserBadge | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| UserLevel | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| Transacao | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| LogAcesso | userId | Não | Restrict/NoAction (sem Cascade declarado) |
| PendingAldeiaChange | requestedById | Sim | Restrict/NoAction (sem Cascade declarado) |
| PendingAldeiaChange | decidedById | Não | Restrict/NoAction (sem Cascade declarado) |
| PedidoEliminacao | requestedById | Sim | Restrict/NoAction (sem Cascade declarado) |
| PedidoEliminacao | decidedById | Não | Restrict/NoAction (sem Cascade declarado) |
| Participacao | userId | Não | Restrict/NoAction (sem Cascade declarado) |
| Participacao | vendedorId | Não | Restrict/NoAction (sem Cascade declarado) |
| AlteracaoParticipacao | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| Notificacao | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| PushSubscription | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| Consentimento | userId | Não | Restrict/NoAction (sem Cascade declarado) |
| DireitoEsquecimento | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| Venda | vendedorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| UserGlobalRole | userId | Sim | Cascade |
| UserAldeiaRole | userId | Sim | Cascade |
| UserPermission | userId | Sim | Cascade |
| AuditLog | userId | Não | Restrict/NoAction (sem Cascade declarado) |
| PedidoCarregamento | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| PedidoCarregamento | vendedorId | Não | Restrict/NoAction (sem Cascade declarado) |
| PedidoCarregamento | confirmadoPorId | Não | Restrict/NoAction (sem Cascade declarado) |
| PedidoCarregamento | autorizadoPorId | Não | Restrict/NoAction (sem Cascade declarado) |
| EntregaSaldo | vendedorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| EntregaSaldo | adminId | Sim | Restrict/NoAction (sem Cascade declarado) |
| GameAnalytics | userId | Não | Restrict/NoAction (sem Cascade declarado) |
| VaultTransaction | criadoPorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| VaultTransaction | aprovadoPorId | Não | Restrict/NoAction (sem Cascade declarado) |
| VendedorCashbox | userId | Sim | Restrict/NoAction (sem Cascade declarado) |
| VendedorCashboxTransaction | criadoPorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| PedidoDepositoCofre | vendedorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| PedidoDepositoCofre | criadoPorId | Sim | Restrict/NoAction (sem Cascade declarado) |
| PedidoDepositoCofre | confirmadoPorId | Não | Restrict/NoAction (sem Cascade declarado) |
| PedidoDepositoCofre | rejeitadoPorId | Não | Restrict/NoAction (sem Cascade declarado) |
| RefreshToken | userId | Sim | Restrict/NoAction (sem Cascade declarado) |

Total: 36 relações explícitas por campo FK para `users.id`? **Correcção de contagem:** a tabela contém 36 linhas, incluindo os campos individuais acima; as relações implícitas M:N são adicionais e listadas abaixo. (Contagem a validar por leitura do schema antes de usar como métrica.)

## 2. Relações implícitas muitos-para-muitos

Estas relações não têm campo FK explícito no modelo dependente; Prisma mantém tabelas de junção implícitas:

- `Badge.users` ↔ `User.badges` — relação `userBadges`.
- `Aldeia.users` ↔ `User` — relação `AldeiaUsers`.
- `Aldeia.admins` ↔ `User` — relação `AldeiaAdmins`.
- `Aldeia.vendedores` ↔ `User` — relação `AldeiaVendedores`.

## 3. Campos com nome de utilizador que não são FK Prisma

- `TwoFactorAuth.userId`: campo escalar `String @unique`, mas o modelo não declara `@relation` para `User`; não é FK declarada no schema Prisma. O teardown remove explicitamente o registo MFA do administrador.
- `RateLimit.key`: não existe relação a `User`; os rate limits MFA usam a chave `mfa-refresh:<hash>`. O teardown remove apenas as chaves correspondentes aos refresh tokens recolhidos para os IDs da fixture.
- `User.aldeiaId` aponta no sentido oposto, de `users` para `aldeias`; não é dependência que impeça apagar um User.

## 4. Ordem de teardown da fixture SPEC 1

A ordem tem de seguir os dados realmente criados pela fixture e permanecer limitada aos identificadores dessa fixture:

1. Remover `TwoFactorAuth` do administrador e os papéis administrativos explicitamente criados (já implementado no hook).
2. Obter os refresh tokens dos utilizadores da fixture.
3. Remover `LogAcesso` e `AuditLog` por `userId IN fixtureUserIds`.
4. Remover `RateLimit` apenas pelas chaves MFA dos tokens recolhidos.
5. Remover `RefreshToken` pelos IDs recolhidos.
6. Remover registos de jogo/sorteio/evento da fixture pela sua cadeia de dependências.
7. Remover os utilizadores da fixture.
8. Remover a aldeia da fixture.

Os modelos com `onDelete: Cascade` (`UserGlobalRole`, `UserAldeiaRole`, `UserPermission`) não exigem eliminação manual para satisfazer a FK, embora a fixture possa removê-los explicitamente para tornar a limpeza previsível. Não se deve apagar indiscriminadamente linhas de outras tabelas.

## 5. Prova de execução

No CI do commit `03b32b09b87322ae85f134524b817e0de986a815`:

- Log de teardown: `[SPEC 1 teardown] logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2`.
- B4.2: teste assinalado ✓, resposta esperada HTTP 409.
- Playwright: 222 passed, 3 skipped, sem falhas.
- CI — Lint, Typecheck & Tests: SUCCESS.
- Audit — Cycle 0 (Bun / SQLite): SUCCESS.
- Migration & Seed Ledger Validation: SUCCESS.
- Security Audit: SUCCESS.

Runs:
- CI: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48299723158
- Audit Cycle 0: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48299724015
- Migration validation: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48299723196
- Security Audit: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48299722841

A prova demonstra que o teardown da fixture SPEC 1 terminou sem excepção de FK neste run. Não demonstra que todos os 36 campos relacionais estejam vazios para quaisquer outros utilizadores nem autoriza apagar dados globais.
