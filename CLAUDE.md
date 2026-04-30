# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

FlowGuard is an automated API contract testing service that intercepts traffic, infers schemas, detects breaking changes, and alerts teams before they break consumers.

## Architecture

Monorepo (pnpm workspaces + Turborepo):

- `apps/api/` — Fastify 5 backend (port 3001): ingest endpoint, REST API, Stripe billing
- `apps/web/` — Next.js 14 dashboard (port 3000, App Router): Clerk auth, SWR, Recharts, Tailwind
- `apps/worker/` — BullMQ job processor: schema diffing + alert fanout
- `packages/contracts/` — Shared TypeScript types (`@flowguard/contracts`)
- `packages/diff-engine/` — Core schema diff algorithm (`@flowguard/diff-engine`), uses vitest
- `packages/sdk-node/` — Express/Fastify middleware SDK (`flowguard-sdk`, dual ESM/CJS via tsup)
- `packages/cli/` — Commander-based CLI (`@flowguard/cli`)
- `packages/github-action/` — GitHub Actions integration (tsup)

Note: `sdk-python`, `sdk-go`, and `sdk-java` have basic implementations but are not production-ready.

## Commands

```bash
pnpm install                    # pnpm@9.15.4 required
pnpm dev                        # Start all apps (Turbo)
pnpm build                      # Build all packages
pnpm test                       # Run all tests
pnpm typecheck                  # TypeScript check all
pnpm lint                       # ESLint
pnpm format                     # Prettier

# Package-specific dev
pnpm --filter api dev           # API only (port 3001)
pnpm --filter web dev           # Web only (port 3000)
pnpm --filter worker dev        # Worker only

# Package-specific tests
pnpm --filter @flowguard/diff-engine test         # Diff engine tests (vitest)
pnpm --filter @flowguard/diff-engine test:watch   # Diff engine tests (watch mode)
pnpm --filter @flowguard/diff-engine test:coverage # Diff engine tests with coverage
pnpm --filter sdk-node test                       # SDK tests (vitest)
pnpm --filter @flowguard/github-action test       # GitHub action tests (vitest)

# Package-specific builds
pnpm --filter sdk-node build    # Build Node SDK (tsup, dual ESM/CJS)
pnpm --filter @flowguard/github-action build  # Build GitHub action (tsup)

# Database
pnpm --filter api db:migrate           # Run migrations
pnpm --filter api db:migrate:create    # Create migration
pnpm --filter api db:migrate:rollback  # Rollback last migration
pnpm --filter api db:seed              # Seed database
pnpm --filter api db:reset             # Reset DB (seeds/reset.ts)
```

## Build Tooling by Package

| Package | Build | Test |
|---------|-------|------|
| api | `tsc` | none configured |
| web | `next build` | none configured |
| worker | `tsc` | none configured |
| contracts | `tsc` | none configured |
| diff-engine | `tsc` | vitest (362-line test suite) |
| sdk-node | tsup (ESM+CJS+dts) | vitest |
| cli | `tsc` + chmod | none configured |
| github-action | tsup (ESM, minified) | vitest |

## Local Development

1. `docker compose up -d` — PostgreSQL 16 (:5432, user/pass/db: `flowguard`) + Redis 7 (:6379, password: `flowguard_redis`)
2. Copy `apps/api/.env.example` to `apps/api/.env` and configure required env vars
3. `pnpm install && pnpm dev`

Required env vars (from `apps/api/src/config.ts`, Zod-validated at startup): `DATABASE_URL`, `REDIS_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`. Defaults: `postgresql://flowguard:flowguard@localhost:5432/flowguard_dev`, `redis://localhost:6379`.

Optional: `PORT` (3001), `HOST` (0.0.0.0), `NODE_ENV` (development), `LOG_LEVEL` (debug), `ALLOWED_ORIGINS` (comma-separated, defaults to `http://localhost:3000`), `WEBHOOK_SECRET` (min 32 chars, has dev default), `GEMINI_API_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SERVICE_NAME`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

## Data Flow

1. SDK captures traffic → POSTs batched `TrafficSnapshot` to `/ingest`
2. API validates (10MB body limit), deduplicates (SHA256 via Redis 5-min window), enqueues to `contract-analysis` BullMQ queue
3. Worker (concurrency 5) upserts service/env/endpoint (race-safe via `ON CONFLICT ... DO UPDATE SET ... RETURNING id`), loads canonical schema, runs `diffSchemas()`, stores new schema version
4. If breaking changes found: swaps canonical schema, inserts `change_events`, enqueues to `alert-fanout` queue
5. Alert worker (concurrency 10, rate-limited 100/min) fans out to Slack/Email(mock)/PagerDuty/webhooks (with SSRF protection via `ipaddr.js`)

## Auth

Two auth systems:
- **API keys** (`apps/api/src/plugins/auth.ts`): `fg_live_`/`fg_test_` prefix, first 12 chars used for indexed DB lookup, bcrypt hash, Redis cache (5s TTL), constant-time `crypto.timingSafeEqual`. Scopes: `ingest`, `read`, `admin`. Cache invalidation functions for key revocation/scope changes.
- **Clerk** (`apps/api/src/plugins/clerk.ts`): Real JWT verification via `@clerk/backend` `verifyToken()`. In development, tokens starting with `dev_` bypass verification and use a mock user (`usr_mock_001`). Public routes (no auth): `/ingest`, `/health`, `/billing/webhooks`, `/v1/internal/broadcast`.

## Diff Engine (`packages/diff-engine/src/diff.ts`)

`diffSchemas(prev: DiffInput, next: DiffInput, maxDepth?): Change[]` where `DiffInput = { request: JsonSchema, response: Record<string, JsonSchema> }`.

Recursive property diffing with configurable max depth (default 20). Rename detection uses Levenshtein distance + required-array position matching (0.3 weight) + structural similarity (0.3 weight). Threshold: 0.5 to consider, 0.85 confidence → `FIELD_RENAMED` with HIGH severity. Levenshtein computation skipped for keys > 200 chars.

Severity rules: field removal (CRITICAL if required, HIGH in request, MEDIUM in response), type changes (CRITICAL for incompatible, MEDIUM for widening), new required fields (HIGH in request, MEDIUM in response), enum narrowing (HIGH), optional new fields (INFO), removed status codes (MEDIUM), new status codes (INFO).

## Key Contracts (`packages/contracts/src/index.ts`)

- `TrafficSnapshot`, `IngestPayload`, `IngestResponse` — SDK/API contract
- `Change` / `ChangeType` / `Severity` — 11 change types, 5 severity levels (CRITICAL > HIGH > MEDIUM > LOW > INFO)
- `DiffResult` — changes[] + DiffSummary with severity counts
- `StoredSchema` — persisted schema version
- `ApiError` — consistent error format with `code`, `message`, `docs` URL
- `Plan` / `PLAN_LIMITS` — free (2 services, 10k req/mo), pro (20, 1M), enterprise (unlimited)
- `OrgRole` — `owner`/`admin`/`member`/`readonly`
- `ApiKeyScope` — `ingest`/`read`/`admin`
- `Pagination` — cursor-based pagination pattern

## Database Schema (`apps/api/migrations/`)

4 migrations using `node-pg-migrate`. Core tables: `organizations`, `users`, `members`, `api_keys`, `services`, `environments`, `endpoints`, `schema_versions` (partial unique index on `is_canonical=true`), `change_events` (GIN index on `changes` jsonb), `alert_rules`, `alert_deliveries`, `usage_records`, `audit_logs`, `health_scores`.

## Web App Structure

Next.js App Router — no `src/` directory. Pages under `apps/web/app/`: `dashboard`, `services`, `alerts`, `impact`, `settings`. Root layout uses `ClerkProvider` with dark theme, `OrganizationSwitcher`, `UserButton`, responsive nav. `middleware.ts` applies Clerk middleware to all routes except static assets.

## API Routes

17 route files in `apps/api/src/routes/`. Mounted at: `/ingest`, `/health`, `/billing` (root), `/v1/*` (dashboard, alerts, impact, openapi, sse, mock, webhooks, ai, graphql, grpc, versioning, sla, collaboration, security).

## Key Patterns

- All packages are ES modules (`"type": "module"`) with `.js` extension imports throughout
- Workspace deps: `@flowguard/contracts: "workspace:*"`, `@flowguard/diff-engine: "workspace:*"`
- BullMQ Redis config: `maxRetriesPerRequest: null` + `enableReadyCheck: false` (required for BullMQ compatibility)
- Worker uses `pg.PoolClient` transactions for all DB operations; in-memory `Map` cache for ID lookups
- PII redaction: 25+ field blocklist + pattern matching (email, SSN, Bearer, JWT, AWS key). Applied both in SDK (before send) and API server-side
- Rate limiting: Redis sliding window via Lua scripts, fails open on Redis errors
- Custom webhook signatures: HMAC-SHA256 via `X-FlowGuard-Signature` header
- Health scores: 0-100 from stability (40%), performance (30%), reliability (30%) sub-scores
- OpenTelemetry: auto-instrumentation for http, fastify, pg, ioredis (config in `apps/api/src/otel.js`)
- CORS: dynamic origin check against `ALLOWED_ORIGINS` with dev-mode allow-all
- Helmet CSP: restrictive policy with Clerk domain whitelist
- Global tsconfig: ES2022 target, ESNext modules, `bundler` moduleResolution, strict mode

## Email Alerts

Worker supports multiple email providers via `EMAIL_PROVIDER` env var:
- **AWS SES** (`ses`) — production-ready, requires `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (or IAM role)
- **SendGrid** (`sendgrid`) — requires `SENDGRID_API_KEY`
- **Mock** (`mock`) — development mode, logs to console

Email service (`apps/worker/src/lib/email.ts`) sends HTML emails with responsive design, severity highlighting, and plain text fallback. See `docs/EMAIL_SETUP.md` for setup guide.

## Known Issues

- SDK implementations (Python, Go, Java) exist but are not production-ready
- Pre-existing TypeScript compilation errors in API package (OpenTelemetry dependencies, plugin types)
- Integration tests require running PostgreSQL and Redis infrastructure
