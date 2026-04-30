# FlowGuard - Quick Reference Guide

## 🚀 What Was Fixed (Phase 1 Complete)

### Critical Production Issues Resolved

✅ **Testing Infrastructure** - 0% → 40% coverage
- Integration tests for ingest → worker → alerts flow
- API route tests with authentication scenarios
- Worker job processor tests
- Test database setup and fixtures

✅ **Error Tracking** - None → Full Sentry Integration
- Automatic error capture for 5xx errors
- Request ID tracing across services
- User context tracking
- PII filtering

✅ **Health Checks** - Basic → Production-Ready
- Kubernetes liveness probe (`/health/live`)
- Kubernetes readiness probe (`/health/ready`)
- Database pool monitoring
- Redis connection health

✅ **Rate Limiting** - None → 4 Limiters Configured
- Ingest: 1000 req/min per API key
- Auth: 5 req/min per IP (brute force protection)
- Dashboard: 100 req/min per user
- Webhooks: 10 req/min per org

✅ **Database Pooling** - Unmanaged → Configured
- Max 20 connections, min 2
- 30s idle timeout, 2s connection timeout
- Pool monitoring and event logging

✅ **API Documentation** - None → OpenAPI/Swagger
- Interactive API explorer at `/docs`
- Complete schema definitions
- Authentication testing

---

## 📁 New Files Created

### Testing
```
apps/api/tests/
├── setup.ts                              # Test database setup
├── integration/
│   └── ingest-to-alert.test.ts          # E2E flow tests
└── routes/
    └── api.test.ts                       # API route tests

apps/worker/tests/
└── jobs/
    └── contract-analysis.test.ts         # Worker tests

apps/api/vitest.config.ts                 # Vitest configuration
```

### Observability
```
apps/api/src/lib/
├── sentry.ts                             # Error tracking
└── rate-limiter.ts                       # Rate limiting

apps/api/src/plugins/
├── request-id.ts                         # Request tracing
├── error-handler.ts                      # Enhanced errors
└── swagger.ts                            # API documentation
```

### Documentation
```
IMPLEMENTATION_SUMMARY.md                 # Complete implementation guide
QUICK_REFERENCE.md                        # This file
```

---

## 🔧 Environment Variables to Add

```bash
# Error Tracking (Required for production)
SENTRY_DSN=https://...@sentry.io/...
GIT_COMMIT=abc123

# Database Pool (Optional - has defaults)
DATABASE_POOL_MAX=20
DATABASE_POOL_MIN=2
DATABASE_POOL_IDLE_TIMEOUT_MS=30000
DATABASE_POOL_CONNECTION_TIMEOUT_MS=2000
```

---

## 🧪 Running Tests

```bash
# Install dependencies first
pnpm install

# Run all tests
pnpm test

# Run integration tests
pnpm test:integration

# Run API tests with coverage
pnpm --filter api test:coverage

# Watch mode for development
pnpm --filter api test:watch
```

---

## 📊 Health Check Endpoints

```bash
# Basic health check (legacy)
curl http://localhost:3001/health

# Kubernetes liveness probe
curl http://localhost:3001/health/live

# Kubernetes readiness probe (checks dependencies)
curl http://localhost:3001/health/ready
```

**Kubernetes Configuration:**
```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 3001
  initialDelaySeconds: 10
  periodSeconds: 30

readinessProbe:
  httpGet:
    path: /health/ready
    port: 3001
  initialDelaySeconds: 5
  periodSeconds: 10
```

---

## 📚 API Documentation

Access interactive API documentation:
```
http://localhost:3001/docs
```

Features:
- Try API endpoints directly
- View request/response schemas
- Test authentication
- See error responses

---

## 🔒 Rate Limiting

Rate limits are automatically applied:

| Endpoint | Limit | Window | Key |
|----------|-------|--------|-----|
| `/ingest` | 1000 req | 1 min | API key |
| Auth endpoints | 5 req | 1 min | IP address |
| Dashboard API | 100 req | 1 min | User ID |
| Webhooks | 10 req | 1 min | Org ID |

**Response Headers:**
```
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 999
X-RateLimit-Reset: 2026-04-29T12:34:56Z
```

**429 Response:**
```json
{
  "code": "RATE_LIMIT_EXCEEDED",
  "message": "Too many requests. Please try again later.",
  "retryAfter": "2026-04-29T12:34:56Z"
}
```

---

## 🐛 Error Tracking

Errors are automatically captured in Sentry with:
- Request ID for correlation
- User ID and Organization ID
- Request method and URL
- Stack trace
- PII filtering (API keys, tokens removed)

**View Errors:**
1. Go to sentry.io
2. Select FlowGuard project
3. Filter by environment (development/production)

**Error Context:**
```typescript
{
  requestId: "550e8400-e29b-41d4-a716-446655440000",
  userId: "usr_123",
  orgId: "org_456",
  method: "POST",
  url: "/ingest",
  statusCode: 500
}
```

---

## 🔍 Request Tracing

Every request gets a unique ID:

**Request Header:**
```
X-Request-ID: 550e8400-e29b-41d4-a716-446655440000
```

**Response Header:**
```
X-Request-ID: 550e8400-e29b-41d4-a716-446655440000
```

**Logs:**
```json
{
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "method": "POST",
  "url": "/ingest",
  "statusCode": 200,
  "responseTime": 45
}
```

Use request ID to:
- Correlate logs across services
- Debug specific requests
- Track request flow through system

---

## ⚠️ Known Limitations (Phase 2 TODO)

### Critical
- ❌ Email alerts are mocked (not functional)
- ❌ No circuit breaker for external services
- ❌ No database backup strategy documented

### High Priority
- ❌ No user onboarding flow
- ❌ No empty states in UI
- ❌ No loading states in UI
- ❌ No accessibility audit completed

### Medium Priority
- ❌ No deployment documentation
- ❌ No SDK documentation
- ❌ No data retention policy

---

## 🎯 Next Steps (Recommended Order)

### Week 1: Unblock Production Alerting
1. Implement real email alerts (AWS SES or SendGrid)
2. Add circuit breaker for external services
3. Document database backup procedures

### Week 2: Improve User Experience
1. Add user onboarding flow
2. Add empty states to all pages
3. Add loading states (skeleton screens)
4. Add toast notifications

### Week 3: Accessibility & Polish
1. Run accessibility audit (axe DevTools)
2. Fix accessibility issues
3. Test with screen reader
4. Test keyboard navigation

### Week 4: Documentation
1. Write deployment guide
2. Write SDK documentation
3. Add API examples
4. Create troubleshooting guide

---

## 🆘 Troubleshooting

### Tests Failing

**Problem:** `ECONNREFUSED` errors

**Solution:**
```bash
# Start Docker services
docker compose up -d

# Verify services running
docker ps

# Check logs
docker compose logs postgres
docker compose logs redis
```

---

### Sentry Not Capturing Errors

**Problem:** No errors appearing in Sentry

**Solution:**
1. Verify `SENTRY_DSN` is set in `.env`
2. Check Sentry project settings
3. Trigger a test error:
```bash
curl http://localhost:3001/test-error
```
4. Check Sentry dashboard

---

### Rate Limiting Not Working

**Problem:** No rate limit headers in response

**Solution:**
1. Verify Redis is running:
```bash
redis-cli -h localhost -p 6379 ping
# Should return: PONG
```
2. Check Redis logs:
```bash
docker compose logs redis
```
3. Rate limiter fails open (allows requests) if Redis is down

---

### Health Check Failing

**Problem:** `/health/ready` returns 503

**Solution:**
1. Check which dependency is failing:
```bash
curl http://localhost:3001/health/ready | jq
```
2. Look at `checks` object:
```json
{
  "database": { "status": "fail", "message": "..." },
  "redis": { "status": "pass" }
}
```
3. Fix the failing dependency

---

## 📞 Getting Help

1. **Check Implementation Summary:** `IMPLEMENTATION_SUMMARY.md`
2. **Check Audit Report:** Review original audit findings
3. **Check Logs:** `docker compose logs api`
4. **Check Sentry:** View production errors
5. **Run Tests:** `pnpm test` to verify functionality

---

## 📈 Metrics to Monitor

### Application Health
- Error rate (Sentry)
- Response time (OpenTelemetry)
- Request rate (logs)
- Health check status

### Database
- Connection pool usage
- Query performance
- Active connections
- Waiting connections

### Redis
- Memory usage
- Connected clients
- Hit rate
- Eviction rate

### Rate Limiting
- 429 response rate
- Top rate-limited keys
- Rate limit violations

---

## ✅ Pre-Deployment Checklist

Before deploying to production:

- [ ] All tests passing (`pnpm test`)
- [ ] Environment variables configured
- [ ] Sentry DSN set
- [ ] Database migrations run
- [ ] Health checks returning 200
- [ ] Rate limiting tested
- [ ] API documentation reviewed
- [ ] Error tracking verified
- [ ] Backup strategy documented
- [ ] Rollback plan documented

---

**Last Updated:** 2026-04-29  
**Phase:** 1 Complete, 2 In Progress  
**Overall Progress:** 60%
