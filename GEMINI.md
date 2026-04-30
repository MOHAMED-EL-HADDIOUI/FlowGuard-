# FlowGuard 🛡️

**FlowGuard** is an automated API Contract Testing as a Service. It enables microservices to auto-detect breaking changes in API contracts using 1-line SDK integrations, preventing silent consumer failures before they reach production.

## Project Overview

### Architecture
FlowGuard is a monorepo built using **PNPM Workspaces** and **Turborepo**.

- **Apps:**
  - `apps/api`: **Fastify** backend (Node.js/TypeScript). Handles API ingestion, dashboard requests, alerts, and management.
  - `apps/web`: **Next.js 14** (App Router) dashboard. Built with **Tailwind CSS** and **Clerk** for authentication.
  - `apps/worker`: **BullMQ** worker process for background schema inference, contract diffing, and notification dispatch.
- **Packages:**
  - `packages/contracts`: Shared TypeScript types and schemas used across the monorepo.
  - `packages/diff-engine`: Core logic for schema structural comparison and severity scoring.
  - `packages/sdk-*`: Client libraries for **Node.js**, **Python**, **Go**, and **Java** that intercept traffic for contract validation.
- **Infrastructure:**
  - **Database:** PostgreSQL (using `node-pg-migrate` for migrations).
  - **Cache/Queue:** Redis (used for session storage and BullMQ job management).
  - **Auth:** Clerk (Next.js & Fastify integration).

---

## Building and Running

### Prerequisites
- Node.js 20+
- PNPM 9+
- Docker & Docker Compose (for local infrastructure)

### Setup
1.  **Install dependencies:**
    ```bash
    pnpm install
    ```
2.  **Start infrastructure (PostgreSQL & Redis):**
    ```bash
    docker-compose up -d
    ```
3.  **Run Migrations:**
    Navigate to `apps/api` and run:
    ```bash
    pnpm --filter @flowguard/api db:migrate
    ```

### Key Development Commands
Run these from the project root:

- **Start all services (Dev mode):**
  ```bash
  pnpm dev
  ```
- **Build all projects:**
  ```bash
  pnpm build
  ```
- **Run tests across monorepo:**
  ```bash
  pnpm test
  ```
- **Type-check all files:**
  ```bash
  pnpm typecheck
  ```
- **Lint all files:**
  ```bash
  pnpm lint
  ```
- **Format codebase:**
  ```bash
  pnpm format
  ```

---

## Development Conventions

- **Type Safety:** Strict TypeScript usage is enforced across all packages and apps. Shared types should be defined in `packages/contracts`.
- **API Design:** New API endpoints in `apps/api` should be registered as Fastify plugins in `src/routes/`.
- **Database Migrations:** Use `node-pg-migrate` for all schema changes in `apps/api/migrations`.
- **Authentication:** Always use the `clerkAuth` plugin for protecting routes in the backend.
- **State Management:** The dashboard uses SWR for data fetching and Recharts for visualization.
- **Background Tasks:** Any heavy processing (e.g., comparing massive OpenAPI specs) must be offloaded to the worker via BullMQ.
- **SDK Consistency:** When adding features to the core `diff-engine`, ensure that the schema inference logic remains compatible across all SDK implementations (Node, Python, Go, Java).
