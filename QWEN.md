# FlowGuard - QWEN.md

## Project Overview

**FlowGuard** is an automated API contract testing service that intercepts traffic, infers schemas, detects breaking changes, and alerts teams before they break consumers. It provides a "drop-in SDK" approach for multiple languages that requires minimal configuration.

**Core Value Proposition:** Drop a 1-line SDK → auto-detect breaking changes → never break consumers again.

## Architecture

```
Monorepo (pnpm workspaces + Turborepo)
├── apps/
│   ├── api/       → Fastify backend (port 3001) - handles ingest + REST API
│   ├── web/       → Next.js 14 dashboard with Clerk auth (port 3000)
│   └── worker/    → BullMQ job processor for async tasks
├── packages/
│   ├── contracts/ → Shared TypeScript types (JsonSchema, Change, DiffResult)
│   ├── diff-engine/ → Core schema diff algorithm with vitest tests
│   ├── sdk-node/  → Express/Fastify middleware SDK (ESM + CJS)
│   ├── sdk-python/ → Python SDK (FastAPI, Django, Flask)
│   ├── sdk-go/    → Go SDK (Gin, Echo, chi)
│   ├── sdk-java/  → Java SDK (Spring Boot)
│   ├── cli/       → CLI tool (commander-based)
│   └── github-action/ → GitHub Actions integration
└── infra/
    └── docker/    → Docker Compose for local development
```

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Monorepo** | pnpm workspaces, Turborepo |
| **Language** | TypeScript (ES modules) |
| **API** | Fastify 5, Zod validation |
| **Web** | Next.js 14 App Router, Clerk auth |
| **Worker** | BullMQ 5, ioredis |
| **Database** | PostgreSQL 16, node-pg-migrate |
| **Cache/Queue** | Redis 7 |
| **Testing** | Vitest |
| **Styling** | Tailwind CSS, Recharts |
| **Build** | tsup (SDKs), tsc (packages) |

## Directory Structure

```
FlowGuard/
├── apps/
│   ├── api/           # Fastify REST API
│   │   ├── src/       # Route handlers, plugins
│   │   ├── migrations/# Database migrations
│   │   └── seeds/     # Database seeders
│   ├── web/           # Next.js dashboard
│   │   └── app/       # App Router pages
│   └── worker/        # Background job processor
│       └── src/       # Job processors
├── packages/
│   ├── contracts/     # Shared types (workspace:*)
│   ├── diff-engine/   # Schema comparison logic
│   ├── sdk-node/      # Node.js SDK
│   ├── sdk-python/    # Python SDK
│   ├── sdk-go/        # Go SDK
│   ├── sdk-java/      # Java SDK
│   ├── cli/           # CLI tool
│   └── github-action/ # GitHub Actions plugin
├── infra/
│   └── docker/        # Docker configuration
├── .github/
│   └── workflows/     # CI/CD pipelines
└── docs/              # Documentation
```

## Building and Running

### Package Manager
- **Required:** pnpm@9.15.4
- **Install:** `pnpm install`

### Root Commands
```bash
pnpm dev              # Start all apps in dev mode (Turbo)
pnpm build            # Build all packages and apps
pnpm test             # Run all tests
pnpm typecheck        # TypeScript check all packages
pnpm lint             # ESLint all packages
pnpm format           # Prettier format
```

### Filter Commands (Package-Specific)
```bash
# Development
pnpm --filter api dev         # Fastify API (port 3001)
pnpm --filter web dev         # Next.js web (port 3000)
pnpm --filter worker dev      # BullMQ worker
pnpm --filter diff-engine dev # Diff engine watch mode

# Building
pnpm --filter sdk-node build      # Build Node SDK (tsup)
pnpm --filter sdk-python build    # Build Python SDK
pnpm --filter contracts build     # Build shared contracts
pnpm --filter diff-engine build   # Build diff engine

# Testing
pnpm --filter diff-engine test        # Run diff engine tests
pnpm --filter diff-engine test:watch  # Vitest watch mode
pnpm --filter diff-engine test:coverage # With coverage
pnpm --filter sdk-node test           # Run Node SDK tests

# Type Checking
pnpm --filter api typecheck
pnpm --filter web typecheck
pnpm --filter sdk-node typecheck
```

### Database Commands (API)
```bash
pnpm --filter api db:migrate          # Run migrations
pnpm --filter api db:migrate:rollback # Rollback migrations
pnpm --filter api db:migrate:create   # Create new migration
pnpm --filter api db:seed             # Seed database
pnpm --filter api db:reset            # Reset database
```

## Local Development Setup

### 1. Start Infrastructure (Docker)
```bash
docker compose up -d
```
This starts:
- **PostgreSQL 16** on port 5432 (user: `flowguard`, password: `flowguard`, db: `flowguard_dev`)
- **Redis 7** on port 6379

### 2. Environment Setup
Copy environment files:
```bash
cp apps/api/.env.example apps/api/.env
```

Required environment variables (see `.env.example`):
- `DATABASE_URL` - PostgreSQL connection string
- `REDIS_URL` - Redis connection string
- `CLERK_SECRET_KEY` - Clerk authentication
- `STRIPE_SECRET_KEY` - Billing integration

### 3. Install Dependencies
```bash
pnpm install
```

### 4. Run Development
```bash
pnpm dev  # Starts all apps via Turbo
```

## Key Packages

### @flowguard/contracts
Shared TypeScript types used across all packages:
- `JsonSchema` / `JsonSchemaProperty` - Schema representation
- `TrafficSnapshot` - SDK traffic data (method, path, requestSchema, responseSchema)
- `Change` / `ChangeType` / `Severity` - Breaking change detection
- `DiffResult` - Diff results with severity counts

### @flowguard/diff-engine
Core schema comparison algorithm:
- Detects field removals (CRITICAL if required)
- Type changes (CRITICAL for incompatible, MEDIUM for widening)
- New required fields in requests (HIGH severity)
- Enum value removals
- Field renames (via Levenshtein distance)

**Severity Levels:** CRITICAL > HIGH > MEDIUM > LOW > INFO

### flowguard-sdk (Node.js)
- Express middleware: `flowguard()`
- Fastify plugin: `fastifyFlowGuard()`
- Auto-captures request/response schemas
- Supports both ESM and CJS (via tsup)
- PII redaction before sending to API

## API Structure (apps/api)

Fastify server with route prefixes:
- `/ingest` - SDK traffic ingestion
- `/v1/*` - Dashboard API (services, alerts, impact, webhooks, etc.)
- `/billing` - Stripe integration
- `/health` - Health checks

Key plugins: `cors`, `clerkAuth`, `auditLogPlugin`, `rateLimit`, `healthScore`

## Web App (apps/web)

Next.js 14 App Router with Clerk authentication:
- `/dashboard` - Overview with metrics
- `/services` - Service listing and management
- `/settings` - Configuration

Uses: SWR for data fetching, Recharts for visualization, Tailwind CSS

## Testing

### Test Framework
- **Primary:** Vitest (diff-engine, SDKs)
- **Coverage:** V8 coverage provider

### Running Tests
```bash
# All tests
pnpm test

# Specific package
pnpm --filter @flowguard/diff-engine test
pnpm --filter flowguard-sdk test

# With coverage
pnpm --filter @flowguard/diff-engine test:coverage

# Watch mode
pnpm --filter @flowguard/diff-engine test:watch
```

## Development Conventions

### TypeScript
- **Target:** ES2022
- **Module:** ESNext with bundler resolution
- **Strict mode:** Enabled
- **Output:** `dist/` directory
- **Declaration files:** Generated

### Code Style (Prettier)
```json
{
  "semi": true,
  "singleQuote": true,
  "trailingComma": "all",
  "printWidth": 100,
  "tabWidth": 2
}
```

### Module System
- All packages use ES modules (`"type": "module"`)
- SDKs output both ESM and CJS via tsup
- Shared dependencies use `workspace:*` protocol

### Build Outputs
- Packages: `dist/` with `.d.ts` declarations
- SDKs: `dist/index.js` (ESM), `dist/index.cjs` (CJS)
- Web: `.next/` (Next.js build)

## Infrastructure

### Docker Compose
```yaml
services:
  postgres:  # PostgreSQL 16-alpine :5432
  redis:     # Redis 7-alpine :6379
```

### Database Migrations
- Tool: `node-pg-migrate`
- Location: `apps/api/migrations/`
- Language: TypeScript

## CI/CD

GitHub Actions workflows (`.github/workflows/`):
- Lint and typecheck
- Test suite
- Build verification
- Integration tests
- Security scanning
- Deployment

## Known Issues / Notes

- CLI and github-action packages have TypeScript strict mode warnings (cosmetic, use `as any` casts)
- AuthContext uses `apiKeyId` not `userId` for audit logging
- Enum narrowing (string → enum) is INFO level; only enum value removal is HIGH/CRITICAL
- Web app requires `@clerk/themes` dependency

## Port Assignments

| Service | Port |
|---------|------|
| Web (Next.js) | 3000 |
| API (Fastify) | 3001 |
| PostgreSQL | 5432 |
| Redis | 6379 |

## Environment Variables

### API (.env)
- `DATABASE_URL` - PostgreSQL connection
- `REDIS_URL` - Redis/BullMQ connection
- `CLERK_SECRET_KEY` - Authentication
- `STRIPE_SECRET_KEY` - Billing
- `PORT` - Server port (default: 3001)

### Web (.env.local)
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `NEXT_PUBLIC_API_URL` - API endpoint
