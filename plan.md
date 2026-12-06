# Trail Hunt — Approved Migration Implementation Plan

## Product and implementation approach

Replace the current Next.js + Firestore stack with a pnpm TypeScript workspace: Vite + React + Tailwind in `apps/web`, Express + Socket.IO + Prisma in `apps/api`, and browser-safe shared contracts in `packages/shared`. PostgreSQL is the only runtime source of truth. All game/admin commands use shared domain services; service mutations validate authorization and state, write through Prisma transactions, and insert transactional outbox records. A dispatcher emits versioned events only after commit. REST provides initial snapshots and reconnect recovery; Socket.IO authenticates sessions, authorizes resource rooms and relays live state. The Redis Socket.IO adapter remains optional until multi-instance scale requires it.

Preserve existing game/API behavior, scoring, ranking, device lock, state timing, participant/admin capabilities, rerouting, export/import/seed, cache and security. Retain existing Next/Firebase source until Vite/Express parity is verified, then remove Firebase/Next runtime dependencies. Do not provision or migrate a live database until PostgreSQL configuration and any source data requirements are confirmed.

## Target structure

- `apps/web/`: Vite entry, React participant/admin screens, Tailwind styles, typed REST and Socket.IO clients, localStorage offline cache.
- `apps/api/src/`: Express app/server, REST routers, cookies/auth, validation, Prisma-backed services, CSV/import helpers, Socket.IO authentication/room policies, event outbox worker.
- `apps/api/prisma/`: PostgreSQL schema and migrations.
- `packages/shared/`: safe DTOs, event envelopes, enum/constants and runtime-independent schemas.
- `scripts/`: optional explicit Firestore export/import/reconciliation, never used at runtime.
- Root package scripts, strict TypeScript config, environment placeholders and the Vite route manifest.

## Data, security and behavior invariants

Use relational Event, Team, TeamMember, TeamSession, Location, Puzzle/PuzzleAnswer, TeamStage, AdminSession, OutboxEvent and IdempotencyRecord models with foreign keys, uniqueness and query indexes. Keep correct answers and location codes server-only; client responses are explicit sanitized DTOs. Store only a hash of the participant session secret in PostgreSQL and set the secret in an HttpOnly cookie. Protect admin sessions separately. Check each requested Socket.IO subscription against the authenticated principal and actual database relationship; never trust a client-provided role or room name.

Represent event phase/launch/buffer/cutoff, team assignments and all three stage score/timestamp/flag states. Preserve: non-elimination; fixed puzzle/location per checked-in team per stage; puzzle before directions/sketch; shared location codes; one active phone per team; manual/auto start semantics; hard cutoff; unlimited wrong-answer retries; normalization; partial/base/speed scoring; transit fast-claim review; exact assigned-location code validation; tie-break ranking; admin reset, kill-switch rerouting, setup/import/allocation/seed/export; and current safe participant views/offline text/cache.

All mutations—REST and Socket.IO commands—share the same validated service and Prisma transaction. Use idempotency keys and uniqueness/version checks so an HTTP retry, socket retry or concurrent submission cannot double score. The transaction stores the mutation and versioned outbox event together. Emit audience-specific events after commit; clients dedupe event IDs and reject stale resource versions. REST snapshots resynchronize after reconnection or version gaps. Participant sockets never receive admin details, answer keys, unrevealed directions/sketches or display codes.

## Socket architecture

Rooms are derived server-side after authorization: `event:<id>` and `stage:<id>:<n>` for safe event announcements, `team:<id>` for that team's safe view, and `admins:<id>` for authorized organizers. Location rooms are admin-only unless a concrete team-resource policy warrants otherwise. Domain events include event phase/stage updates, own-team view/score updates, admin dashboard invalidations, reroute alerts, and session resets. Client messages include authenticated subscribe/unsubscribe and optional stage/puzzle/code/admin command events; each command gets an acknowledgement only after commit. REST remains the source for initial state, mutations fallback, and recovery. Reconnect reauthenticates/resubscribes and fetches a fresh versioned REST snapshot. Outbox retries may duplicate delivery, so event IDs and aggregate versions are mandatory. Begin with a single Socket.IO server and PostgreSQL outbox; use Redis adapter only when multi-instance broadcasts are actually needed.

## Design

Retain the existing editorial field-journal/nature-adventure direction. Forest green `#173F35`, sage `#A8B99A`, warm cream `#F5F1E6`, sunlit trail photography, legible responsive mobile-first layouts, restrained topographic motifs, accessible state contrast, subtle reduced-motion-aware transitions. Functionality remains ahead of decorative effects.

## Migration sequence

1. Freeze current page/API/data/security/game contracts and identify whether real Firestore data exists.
2. Add Vite, Express, shared contracts, scripts and health endpoint while leaving old source as temporary reference.
3. Add Prisma schema/migrations, constraints and tests against an isolated PostgreSQL database when available.
4. Port scoring/allocation/view projection and all participant/admin behavior into transaction-backed Express services.
5. Port REST routes with existing paths and response semantics where practical; use DTOs and enforce role/resource authorization.
6. Implement cookie/session auth, authenticated Socket.IO, authorized rooms, shared socket command services, transactional outbox, idempotency, versioning, reconnect/resync and tests.
7. Port participant/admin React experiences to Vite REST + Socket.IO, preserving design and local cache; remove direct browser Firebase access.
8. If real Firestore data must move, perform read-only export, dry-run import, reconciliation and explicit cutover approval. Do not dual-write or claim migration without credentials/evidence.
9. Cut over to Express/PostgreSQL only after parity tests; disable old Firestore writers and maintain a defined rollback snapshot/window.
10. Add Redis adapter only when required by measured multi-instance operation.

## Delivery dependencies

The source repository has no PostgreSQL client/server or Docker runtime configured. Supply a PostgreSQL `DATABASE_URL` for real database connectivity and integration tests; use `.env.example` until then. Keep production hosting/provider neutral until selected. If actual Firestore records need migration, source export credentials and a PostgreSQL destination are required. Do not expose database/admin secrets to Vite or commit them.
