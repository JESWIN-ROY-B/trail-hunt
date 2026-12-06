# Trail Hunt — Proposed Migration Plan

## 1. Goal and constraints

Replace the current Next.js App Router + Firebase/Firestore application with a Vite + React + Tailwind frontend and a Node.js + Express + PostgreSQL + Prisma backend. Add Socket.IO for authenticated real-time communication across connected clients. PostgreSQL is the only authoritative datastore; Firebase/Firestore must not remain a runtime dependency after cutover.

This is a migration, not a product redesign. Preserve the three-stage non-elimination game, participant/admin screens, scoring and ranking, single-device team lock, stage timing and cutoff semantics, puzzle-to-location matching, emergency rerouting, CSV export, import/seed workflows, offline participant cache, and security boundaries. Keep the existing API contracts where practical so client and organizer workflows can transition incrementally. Keep the calm nature-adventure visual system.

All mutations—whether received over REST or an authorized Socket.IO command—must be validated by the backend, committed with Prisma to PostgreSQL, and only then produce real-time events. REST remains the canonical way to load initial state and recover/resynchronize after a disconnect.

## 2. Target repository layout

Use a pnpm TypeScript workspace with clear frontend/backend/shared boundaries:

- `apps/web/`: Vite, React, Tailwind participant and admin experiences; REST client, Socket.IO client, local offline cache.
- `apps/api/`: Express app, REST routers, authentication/session middleware, Socket.IO server, authorization and game services, event dispatcher.
- `packages/shared/`: shared DTOs, request/event schemas, enums and API/socket contracts. Never put server secrets or private puzzle answers in browser-importable modules.
- `apps/api/prisma/schema.prisma`: PostgreSQL schema and generated Prisma Client.
- `apps/api/prisma/migrations/`: ordered schema migrations.
- `apps/api/src/services/`: transaction-backed game/admin commands and query/read models.
- `apps/api/src/realtime/`: socket authentication, room authorization, event contracts, outbox dispatcher and optional adapter setup.
- `scripts/`: Firestore export/import, reconciliation, and cutover verification utilities; import tooling is temporary and not part of runtime.
- Root `.env.example`, workspace scripts, lint/type/test configuration, and deployment documentation limited to required setup/run steps.

Keep runtime configuration portable across hosting providers. Do not select or provision a PostgreSQL host until credentials/deployment preferences are supplied; use a local PostgreSQL container or test database only for development/test, not shared production data.

## 3. Relational data model mapping

Model the current document data in normalized relational tables, preserving stable IDs where possible:

- `Event`: current phase, active stage, launch/buffer/cutoff timestamps, configured durations, break message, and monotonically increasing state version. Current single-event operation can still use an event row; do not hard-code global mutable state into process memory.
- `Team`: stable team code, name, check-in state, members or normalized `TeamMember` rows, cumulative score/elapsed values if retained as denormalized fields, and creation metadata.
- `TeamSession`: team foreign key, hashed or otherwise protected session credential, created/last-seen/revoked timestamps, and active status. Enforce at most one active session per team with a database constraint/transaction. Do not store a raw browser bearer secret unnecessarily.
- `Location`: event/stage, name, exact uppercase six-character display code, directions, sketch URL, minimum transit seconds, active/disabled state and backup designation. Restrict sensitive columns from participant DTOs.
- `Puzzle`: event/stage, linked location, prompt. Store normalized accepted answers in a server-only `PuzzleAnswer` child table or a private database array; never include them in participant/read DTOs.
- `TeamStage` (or `StageAttempt`): unique `(teamId, stage)` row with fixed puzzle/location references, start time/mode, puzzle-solved and code-entered timestamps, elapsed time, points, fast-claim flag, reroute origin, and version. Preserve one assigned puzzle/location per team per stage and shared-location discovery (no location claim/lockout).
- `AdminUser` / `AdminSession`: server-verified organizer identity, role, session revocation/expiry, and permitted event/resource scope. If the existing single organizer password remains the product model, keep its check server-side and issue a revocable secure session; do not silently broaden administrator access.
- `OutboxEvent`: durable unique event ID, aggregate/resource key, event type, safe payload or payload reference, audience/resource scope, aggregate version, creation/delivery state, retry count, and published timestamp. This table is written in the same transaction as each mutation.
- Optional `IdempotencyRecord`: unique actor + operation key, request hash, result reference/status, and expiry, to make retried REST/socket commands safe.

Use foreign keys, unique constraints, check constraints where supported, and indexes for event/stage/team, active sessions, assignment lookups, unclaimed assignments during reroutes, and event cursor reads. Store score values with two-decimal precision; retain server-owned time/scoring calculations. Represent stage as a constrained small integer and phase/start mode/status as enums or validated strings.

## 4. Auth, authorization, and security model

- REST and Socket.IO use the same server-validated session identity. Prefer an opaque, revocable, HTTP-only, Secure, SameSite-appropriate cookie for browser sessions; the cookie is supplied to the Socket.IO handshake by the browser. Configure cookie policy correctly for the production origin and embedded Preview if applicable, and retain a separate safe local-development mode.
- Participant authentication validates the team code and check-in status. The server creates/recovers the one active team session; a second unmatched device receives the exact existing device-lock message. Admin authentication remains separate from participant identity.
- Socket handshake middleware parses and validates the cookie/session against PostgreSQL and attaches a typed principal. Never trust a client-provided role, team ID, admin flag, or room name.
- Every socket subscription request is independently authorized against the authenticated principal and the database resource relationship. Deny by default; rate-limit subscription changes; disconnect/revoke sockets when a session is reset, checked out, disabled, or expired.
- Derive rooms on the server after authorization. Initial room set for this game: `event:<eventId>` for authorized event-safe state; `stage:<eventId>:<stage>` for safe stage announcements; `team:<teamId>` for that team's safe view; `location:<locationId>` only for appropriately authorized operations; and `admins:<eventId>` for authorized organizers. Do not add branch/section/course rooms unless those entities are actually part of the application domain.
- Participant-safe events must never contain accepted answers, display codes, unearned directions/sketches, other teams' session details, or admin-only metadata. Use distinct DTOs/payloads for participant and admin audiences; rooms are not a substitute for payload-level data minimization.
- Keep CORS/origin policy explicit; require TLS in production, secure cookies, input validation, output shaping, request-size limits, rate limits for login/guess/code actions, and audit admin mutations. No secrets or connection strings go to Vite/browser bundles.

## 5. REST and shared mutation-service migration

Move the existing `/api/team/*` and `/api/admin/*` behavior into Express routers, keeping paths and request/response shapes as compatible as possible. The frontend can then switch from Next.js route handlers to the Express base URL without changing game semantics.

Participant REST routes include login/session recovery, active team view, event state, stage start, puzzle submission and code submission. Admin REST routes include login/logout/session, dashboard snapshot, location/puzzle/team create/import/update, allocation, seed, stage control, device reset, location disable/reroute, and CSV export. Read-only endpoints return explicit DTOs, never raw Prisma rows.

Each mutation route calls the same domain service used by its corresponding Socket.IO command, if that command is enabled. Within a Prisma `$transaction`, the service rechecks current event phase/cutoff and actor/session, applies the state transition, recalculates scores/rank fields as needed, increments resource versions, stores idempotency state, and inserts the safe outbox event(s). Return success only after commit. Invalid or stale commands return structured conflict/validation responses and emit no success event.

Preserve the required game rules exactly:

- Only checked-in teams can join; one active session/device per team.
- Stage launch writes server-owned launch, buffer, cutoff, and duration values. Manual and auto-start modes retain current timestamps and clamping semantics.
- No cooldown for wrong puzzle answers. Normalize answers with trim/lowercase and award partial credit only once when solved.
- Code entry must match the exact assigned puzzle's linked location, not merely any active code; reject before start, after cutoff, before puzzle solve, and after a previous successful code. Correct code claims do not lock the location for another team.
- Compute speed bonus and transit flags on the server; retain stage bases/partials and tie-break ranking.
- Emergency disable marks the location disabled and, in one transaction, reroutes only unclaimed teams in the active stage to a valid active backup location and linked puzzle, resets the appropriate stage state, and records an alert. Already-scored teams remain unchanged.

## 6. Socket.IO event architecture

### Connection and command flow

Use Socket.IO namespaces only if a later isolation need justifies them; begin with one namespace and strict event contracts. The server authenticates at connection, records the principal, and limits connection/subscription rates. Clients request subscriptions with resource identifiers; the server checks authorization and joins server-derived room names. Clients cannot directly emit broadcast events or select arbitrary rooms.

Support bidirectional operation without creating parallel game logic:

- Client-to-server subscription events: `realtime:subscribe` and `realtime:unsubscribe`, each acknowledged with authorized room/resource scope or a denial.
- Client-to-server optional command events: `team:stage.start`, `team:puzzle.submit`, `team:code.submit`, and admin commands only when the same command service is used by REST. Each uses a client-generated idempotency key, schema validation, session/resource authorization, a Prisma transaction, and an acknowledgement containing committed result/version. If the client is offline or the socket command fails, REST remains the fallback.
- Server-to-client events are emitted only after a committed transaction. Prefer the transactional outbox dispatcher so process restarts do not lose committed changes. The dispatcher marks delivery only after publish and retries failures; duplicate delivery is expected and clients deduplicate by event ID and aggregate version.

### Versioned server event envelope

All events use a versioned envelope such as:

`{ eventId, type, schemaVersion, occurredAt, eventIdScope, resourceId, resourceVersion, actorType, payload }`.

Do not send universal payloads to every room. Generate safe per-audience event payloads. Initial types include:

- `event.phase.changed` — event-safe phase/timing/break state.
- `stage.launched` / `stage.ended` — stage-safe launch, buffer and cutoff values.
- `team.view.updated` — sanitized current state for the owning team only.
- `team.score.updated` — team-safe own score, with a richer version for authorized admins.
- `team.checkin.changed`, `team.session.reset`, `team.assignment.rerouted` — admin event plus a separate safe alert/view update for the affected team.
- `location.status.changed` — admin-scoped details; participants receive only relevant reroute/alert state, never the code.
- `admin.dashboard.updated` — compact admin-only resource invalidation/version hint where sending full team/location records is unnecessary.

### Reconnect and recovery

Enable Socket.IO reconnection with bounded exponential backoff and jitter. On reconnect, the client reauthenticates and resubscribes to its previously desired resources; server authorization is re-evaluated every time. The client then calls REST snapshot endpoints and reconciles state by aggregate version/event cursor before applying later socket events. If the cursor is outside retention or a version gap is detected, discard the incremental stream and replace state from the REST snapshot. Do not assume Socket.IO connection-state recovery alone is a durable replay mechanism.

## 7. Outbox, idempotency, and concurrency

The transactional outbox is the delivery boundary: a data mutation and its intended event records commit together; no event is emitted before commit. A dispatcher claims pending outbox rows using safe database locking/leases, emits to authorized rooms, and retries delivery. Multiple instances coordinate through PostgreSQL outbox claiming. Event IDs remain stable across retries.

Use idempotency keys on mutating requests/commands. Database uniqueness prevents double scoring if an HTTP retry and socket retry race. Use optimistic version checks or serializable/row-locking transactions around team-stage score changes, session locks, allocation, and reroutes. Keep the domain service as the single implementation for REST and Socket.IO. Treat duplicate/old events as harmless: clients track event IDs and per-resource versions.

## 8. Frontend migration

- Replace Next.js routing/components with Vite entry points and React Router only if multiple route-level pages require it; otherwise use a small route switch for `/`, `/admin/login`, and `/admin` to minimize dependency weight.
- Preserve participant and admin UI, nature-adventure styles, exact offline banner text, localStorage cache, countdown displays, live team table, controls and export.
- Remove all browser Firebase Auth/Firestore SDK usage. Add a small typed REST client for snapshots/commands and a Socket.IO client wrapper for connection, subscriptions, acknowledgement handling, reconnection, and versioned event reduction.
- Keep the participant offline cache restricted to that team's already-revealed puzzle/directions/sketch/session context; never cache accepted answers or location codes.
- Use REST snapshots for initial rendering, login recovery, reauthentication, reconnect reconciliation, and socket errors. Treat socket events as incremental updates, not the only source of truth.

## 9. Migration sequence and gates

1. **Baseline and contract freeze:** Inventory every existing page, endpoint, data field, state transition, authorization check and test. Freeze the REST/DTO/game behavior contracts and identify current Firebase data that actually needs migration. No source changes until the plan is approved.
2. **Workspace foundation:** Add Vite frontend, Express backend, shared TypeScript contracts, test scripts, environment examples and health endpoint. Keep the existing app available until parity gates pass; do not leave two competing production write paths enabled.
3. **Prisma schema and migrations:** Implement relational schema, constraints and indexes; generate Prisma Client; verify migrations against a disposable PostgreSQL test database. Add unit tests for scoring, allocation, authorization policies and state transitions.
4. **Domain services:** Port participant/admin operations to transaction-backed service functions. Test cutoff races, duplicate submissions, unique sessions, scoring precision, shared location codes and reroute atomicity.
5. **REST parity:** Port endpoints and DTOs to Express. Add API tests for expected statuses/payloads, authorization, validation and no data leakage. Confirm all database writes occur through Prisma services.
6. **Auth and Socket.IO:** Add shared session validation, handshake authentication, per-room/resource checks, safe event DTOs, client acknowledgements, outbox dispatcher, idempotency, reconnection/resync, and multi-client integration tests. Verify that unauthenticated clients cannot connect or subscribe and that one team's socket cannot read another team's updates.
7. **Frontend cutover:** Switch Vite client to Express REST and Socket.IO. Compare behavior and visuals to current pages, then remove Firebase client imports and Next.js-only routing code.
8. **Data migration (only if needed):** Export from Firestore using an explicit read-only extraction step; transform to relational rows in a staging database; verify counts, IDs, assignments, timestamps, points, event state and secret separation; run a dry run and reconciliation report. Import production data only after backup and explicit cutover approval. Do not claim migration is complete without configured source and target credentials.
9. **Cutover:** Freeze writes during final export/import, verify the relational snapshot and invariants, switch the app/backend traffic to the new stack, and disable old Firestore write handlers. Retain a rollback window and documented rollback criteria; avoid dual writes because they can diverge.
10. **Scale readiness:** Start with one Express/Socket.IO instance and PostgreSQL outbox. Add the Socket.IO Redis adapter only when measured multi-instance deployment requires cross-instance room broadcasts. Redis is optional transport infrastructure; PostgreSQL remains authoritative.

## 10. Acceptance gates before delivery

- Vite frontend, Express backend and Prisma migrations build and typecheck cleanly; no Firestore/Firebase runtime dependency remains.
- Existing participant/admin REST capabilities and game outcomes are preserved, with documented response compatibility where path payloads changed.
- Every mutation validates actor, session, role, resource and game rules before Prisma writes; writes and outbox records commit atomically; no success event is published before commit.
- Authenticated and authorized clients receive only their permitted events; unauthorized subscriptions and private-answer/code exposure are blocked and tested.
- Multiple connected clients observe committed updates; disconnect/reconnect triggers REST recovery; duplicate requests/events do not duplicate scoring or regress state.
- Critical workflows pass on PostgreSQL: team login/session lock and reset; stage launch/manual/auto start/cutoff; wrong and correct puzzle attempts; correct/incorrect location code; shared-location multiple claims; ranking; disable/reroute; admin management/export.
- If migrating real data, a reconciliation report validates source/target counts and critical fields before traffic cutover.
- PostgreSQL URL, hosting choice, Redis need, and any required Firebase export credentials are supplied/configured before live data migration or deployment claims.

## 11. Decisions to confirm before implementation

The architecture can proceed with the choices above, but live cutover needs explicit decisions on: (1) PostgreSQL hosting/provider and development database; (2) whether current Firestore has real event data to migrate or is only demo/empty; (3) the session model for the single organizer account and how it is provisioned; and (4) whether Socket.IO commands should handle game mutations in addition to REST, or whether sockets should be limited to subscriptions/acks while REST remains the only mutation transport. The plan recommends sharing one mutation service either way and avoiding duplicate business logic.
