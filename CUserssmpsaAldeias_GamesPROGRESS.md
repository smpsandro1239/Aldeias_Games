
## 29/12/2026 — Sessões ativas (branch )
- RefreshToken model: device/ip/lastUsedAt fields added via migration .
- : lista tokens sem expor o hash, devolve device/ip/lastUsedAt com  para sessão atual.
- : revoga sessão verificada por ownership; sessão atual retorna 400.
- : revoga todas exceto a atual; uid=197609(smpsa) gid=197609 groups=197609 filter só aplicado quando sessão atual existe.
- Rota : rotação propaga  e define  no novo token.
- UI  em  → Segurança: card com device, IP, badge 'Esta sessão', formatação 'Último uso há X' via , botões Terminar/Terminar todas as outras com confirmação.
- Testes:  (15 testes) e  (21 testes) — todos verdes.
- TODO.md e todolist.md atualizados com checkboxes [x] correspondentes.
-  removido (código morto, não importado).

## 29/12/2026 — Sessões ativas (branch )
-  model: // fields added via migration .
- : lista tokens sem expor o token, devolve ;  para sessão atual via cookie.
- : revoga sessão verificada por ownership; sessão atual → 400; AuditLog .
- : revoga todas exceto a atual; uid=197609(smpsa) gid=197609 groups=197609 filter só aplicado quando sessão atual existe.
- : aceita metadata opcional ; rotação () propaga metadata e registra  no novo token.
- UI  em  → Segurança: card com device, IP, badge "Esta sessão"; formatação "Último uso há X" via ; botões "Terminar" (escondido na atual) e "Terminar todas as outras"; confirmação antes; .
- Testes:  (15 testes) e  (21 testes) — todos verdes.
- TODO.md e todolist.md atualizados com checkboxes [x] correspondentes.
-  removido (código morto, não importa).

## 29/12/2026 — Sessões ativas (branch `feat/account-management`)

- `RefreshToken` model: `device`/`ip`/`lastUsedAt` fields added via migration `20261228020000_add_refresh_token_session_metadata`.
- `GET /api/auth/sessions`: lista tokens sem expor o token, devolve `{ id, device, ip, createdAt, lastUsedAt, current }`; `current=true` para sessão atual via cookie.
- `DELETE /api/auth/sessions/[id]`: revoga sessão verificada por ownership; sessão atual → 400; AuditLog `session_revoked`.
- `DELETE /api/auth/sessions`: revoga todas exceto a atual; `id` filter só aplicado quando sessão atual existe.
- `generateRefreshToken`: aceita metadata opcional `{ device, ip, lastUsedAt }`; rotação (`/api/auth/refresh`) propaga metadata e registra `lastUsedAt` no novo token.
- UI `ProfileSessionsActive` em `/perfil` → Segurança: card com device, IP, badge "Esta sessão"; formatação "Último uso há X" via `formatRelativeLastUsed`; botões "Terminar" (escondido na atual) e "Terminar todas as outras"; confirmação antes; termina atual → redireciona /login.
- Testes: `src/__tests__/api/sessions-route.test.ts` (15 testes) e `src/__tests__/profile-sessions-active.test.tsx` (21 testes) — todos verdes.
- TODO.md e todolist.md atualizados com checkboxes [x] correspondentes.
- `src/lib/session-token.ts` removido (código morto, não importa).
