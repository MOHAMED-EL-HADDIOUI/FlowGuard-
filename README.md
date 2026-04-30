# 🛡️ FlowGuard

> **Automated API Contract Testing as a Service**
> Drop a 1-line SDK → auto-detect breaking changes → never break consumers again.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://img.shields.io/badge/CI-passing-brightgreen)]()
[![Version](https://img.shields.io/badge/version-1.0.0-blue)]()
[![SDK: Node](https://img.shields.io/badge/SDK-Node.js-green)]()
[![SDK: Python](https://img.shields.io/badge/SDK-Python-blue)]()
[![SDK: Go](https://img.shields.io/badge/SDK-Go-cyan)]()

---

## The Problem

Microservices break each other **silently**.

- A team ships an API change → removes a field → downstream consumer crashes in production
- Postman tests are manual and brittle
- Pact requires writing mocks and contracts by hand
- Nobody has time to maintain that at scale

**FlowGuard fixes this with zero configuration.**

---

## What FlowGuard Does

```
Your Service  →  FlowGuard SDK (1 line)  →  Traffic Interceptor
                                                     ↓
                                          Schema Inference Engine
                                                     ↓
                                          Contract Diff Engine
                                                     ↓
                                  ┌────────────────────────────┐
                                  │  Breaking Change Detected!  │
                                  │  POST /users → removed      │
                                  │  field: `email` (CRITICAL)  │
                                  └────────────────────────────┘
                                                     ↓
                              CI/CD fails + Slack alert + Dashboard update
```

---

## Quick Start

### Node.js
```bash
npm install flowguard-sdk
```
```js
import { flowguard } from 'flowguard-sdk';
app.use(flowguard({ apiKey: process.env.FLOWGUARD_API_KEY }));
```

### Python
```bash
pip install flowguard-sdk
```
```python
from flowguard import FlowGuardMiddleware
app.add_middleware(FlowGuardMiddleware, api_key=os.environ["FLOWGUARD_API_KEY"])
```

### Go
```bash
go get github.com/flowguard/sdk-go
```
```go
router.Use(flowguard.Middleware(flowguard.Config{APIKey: os.Getenv("FLOWGUARD_API_KEY")}))
```

---

## Repository Structure

```
flowguard/
├── README.md                     ← You are here
├── apps/
│   ├── web/                      ← Next.js dashboard
│   ├── api/                      ← Fastify backend
│   └── worker/                   ← BullMQ job processor
├── packages/
│   ├── sdk-node/                 ← Node.js / Express / Fastify SDK
│   ├── sdk-python/               ← Python / FastAPI / Django SDK
│   ├── sdk-go/                   ← Go / net/http / Gin SDK
│   ├── sdk-java/                 ← Java / Spring SDK
│   ├── diff-engine/              ← Schema diff core logic
│   └── contracts/                ← Shared TypeScript types
├── actions/
│   └── flowguard-check/          ← GitHub Actions CI/CD plugin
├── infra/
│   ├── terraform/                ← AWS infrastructure as code
│   └── docker/                   ← Docker Compose for local dev
└── docs/
    ├── architecture/             ← System design docs
    ├── sdk/                      ← Per-SDK integration guides
    ├── api/                      ← REST API reference
    ├── ci-cd/                    ← CI/CD integration guides
    └── contributing/             ← Contributor guides
```

---

## Documentation Index

| Document | Description |
|----------|-------------|
| [Architecture Overview](docs/architecture/OVERVIEW.md) | System design, data flow, component breakdown |
| [SDK — Node.js](docs/sdk/NODE.md) | Node, Express, Fastify, NestJS integration |
| [SDK — Python](docs/sdk/PYTHON.md) | Python, FastAPI, Django, Flask integration |
| [SDK — Go](docs/sdk/GO.md) | Go, Gin, Echo, chi integration |
| [SDK — Java](docs/sdk/JAVA.md) | Java, Spring Boot integration |
| [API Reference](docs/api/REST_API.md) | Full REST API documentation |
| [CI/CD — GitHub Actions](docs/ci-cd/GITHUB_ACTIONS.md) | GitHub Actions integration |
| [CI/CD — GitLab](docs/ci-cd/GITLAB.md) | GitLab CI integration |
| [CI/CD — CircleCI](docs/ci-cd/CIRCLECI.md) | CircleCI integration |
| [Dashboard Guide](docs/DASHBOARD.md) | Dashboard features and navigation |
| [Diff Engine](docs/architecture/DIFF_ENGINE.md) | Contract diff algorithm and severity scoring |
| [Data Model](docs/architecture/DATA_MODEL.md) | Database schema and entity relationships |
| [Billing & Tiers](docs/BILLING.md) | Pricing, quotas, Stripe integration |
| [Security](docs/SECURITY.md) | PII redaction, auth, encryption |
| [Local Development](docs/contributing/LOCAL_DEV.md) | Getting started for contributors |
| [Deployment](docs/contributing/DEPLOYMENT.md) | Production deployment guide |
| [Changelog](CHANGELOG.md) | Release history |

---

## Pricing

| Tier | Price | Services | Requests/mo |
|------|-------|----------|-------------|
| **Free** | $0 | 2 | 10,000 |
| **Pro** | $299/mo | 20 | 1,000,000 |
| **Enterprise** | Custom | Unlimited | Unlimited |

---

## License

MIT © FlowGuard, Inc.
