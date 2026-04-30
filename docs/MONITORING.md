# FlowGuard Monitoring & Alerting Guide

Complete guide for setting up and using the FlowGuard monitoring stack with Prometheus, Grafana, and AlertManager.

## Table of Contents

- [Overview](#overview)
- [Quick Start](#quick-start)
- [Architecture](#architecture)
- [Installation](#installation)
- [Configuration](#configuration)
- [Dashboards](#dashboards)
- [Alerts](#alerts)
- [Troubleshooting](#troubleshooting)

---

## Overview

FlowGuard uses a modern observability stack:

- **Prometheus** - Metrics collection and storage
- **Grafana** - Visualization and dashboards
- **AlertManager** - Alert routing and notifications
- **OpenTelemetry** - Distributed tracing (optional)

### Key Metrics

**API Metrics:**
- Request rate (requests/second)
- Error rate (5xx, 4xx)
- Response time (p50, p95, p99)
- Active connections

**Worker Metrics:**
- Job processing rate
- Job failure rate
- Queue depth
- Job duration

**Database Metrics:**
- Connection count
- Query rate
- Cache hit ratio
- Deadlocks

**System Metrics:**
- CPU usage
- Memory usage
- Disk usage
- Network I/O

---

## Quick Start

### Deploy Monitoring Stack

```bash
# Deploy to Kubernetes
cd infra/monitoring/k8s
./deploy-monitoring.sh

# Access Grafana
kubectl port-forward -n flowguard svc/grafana-service 3000:3000
# Visit http://localhost:3000
# Default: admin / (see grafana-secrets)
```

### Import Dashboards

```bash
# Dashboards are in infra/monitoring/grafana/dashboards/
# Import via Grafana UI: + → Import → Upload JSON
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    FlowGuard Services                    │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐             │
│  │   API    │  │  Worker  │  │   Web    │             │
│  │ :3001    │  │          │  │ :3000    │             │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘             │
│       │ /metrics    │ /metrics    │ /metrics           │
└───────┼─────────────┼─────────────┼────────────────────┘
        │             │             │
        └─────────────┴─────────────┘
                      │
                      ▼
        ┌─────────────────────────┐
        │      Prometheus         │
        │   Scrapes metrics       │
        │   Evaluates alerts      │
        │   Stores time-series    │
        └────────┬────────────────┘
                 │
        ┌────────┴────────┐
        │                 │
        ▼                 ▼
┌──────────────┐  ┌──────────────┐
│  Grafana     │  │ AlertManager │
│  Dashboards  │  │  Routing     │
│  Queries     │  │  Slack/PD    │
└──────────────┘  └──────────────┘
```

---

## Installation

### Prerequisites

- Kubernetes cluster with kubectl access
- 4GB+ available memory
- 50GB+ available storage (Prometheus data)

### Step 1: Deploy Monitoring Stack

```bash
cd infra/monitoring/k8s
./deploy-monitoring.sh
```

This deploys:
- Prometheus (with 30-day retention)
- Grafana (with datasource pre-configured)
- AlertManager (with Slack/PagerDuty templates)

### Step 2: Configure Secrets

**Update Grafana password:**

```bash
kubectl create secret generic grafana-secrets \
  --from-literal=admin-user=admin \
  --from-literal=admin-password=$(openssl rand -base64 32) \
  -n flowguard \
  --dry-run=client -o yaml | kubectl apply -f -
```

**Update AlertManager config:**

```bash
# Edit alertmanager.yaml with your Slack webhook and PagerDuty key
kubectl edit configmap alertmanager-config -n flowguard

# Reload AlertManager
kubectl rollout restart deployment/alertmanager -n flowguard
```

### Step 3: Verify Installation

```bash
# Check pods
kubectl get pods -n flowguard -l 'app in (prometheus,grafana,alertmanager)'

# Check services
kubectl get services -n flowguard -l 'app in (prometheus,grafana,alertmanager)'

# Test Prometheus
kubectl port-forward -n flowguard svc/prometheus-service 9090:9090
curl http://localhost:9090/-/healthy

# Test Grafana
kubectl port-forward -n flowguard svc/grafana-service 3000:3000
curl http://localhost:3000/api/health
```

---

## Configuration

### Prometheus Configuration

**Scrape Interval:** 15 seconds  
**Retention:** 30 days  
**Storage:** 50GB PVC

**Scrape Targets:**
- FlowGuard API (auto-discovered via Kubernetes)
- FlowGuard Worker (auto-discovered)
- FlowGuard Web (auto-discovered)
- PostgreSQL Exporter (static)
- Redis Exporter (static)

**Edit configuration:**

```bash
kubectl edit configmap prometheus-config -n flowguard
# Reload: kubectl rollout restart deployment/prometheus -n flowguard
```

### Alert Rules

**Location:** `infra/monitoring/prometheus/rules/alerts.yml`

**Alert Groups:**
- `flowguard_api` - API health and performance
- `flowguard_worker` - Worker job processing
- `flowguard_database` - Database health
- `flowguard_redis` - Redis cache health
- `flowguard_system` - System resources

**Update alert rules:**

```bash
kubectl edit configmap prometheus-rules -n flowguard
# Reload: curl -X POST http://prometheus:9090/-/reload
```

### AlertManager Routing

**Default routing:**
- **Critical alerts** → Slack (#flowguard-critical) + PagerDuty
- **Warning alerts** → Slack (#flowguard-alerts)
- **Info alerts** → Slack (#flowguard-alerts)

**Configure Slack:**

```yaml
slack_configs:
  - channel: '#flowguard-alerts'
    api_url: 'https://hooks.slack.com/services/YOUR/WEBHOOK/URL'
```

**Configure PagerDuty:**

```yaml
pagerduty_configs:
  - service_key: 'YOUR_PAGERDUTY_SERVICE_KEY'
```

---

## Dashboards

### Available Dashboards

1. **System Overview** (`system-overview.json`)
   - Service health status
   - Overall request rate
   - Error rate
   - Active alerts
   - Resource usage

2. **API Overview** (`api-overview.json`)
   - Request rate
   - Error rate (4xx, 5xx)
   - Response time (p95)
   - Active connections
   - CPU/Memory usage

3. **Worker Metrics** (`worker-metrics.json`)
   - Job processing rate
   - Queue depth
   - Job duration (p95)
   - Job failure rate
   - CPU/Memory usage

4. **Database Metrics** (`database-metrics.json`)
   - Connection count
   - Query rate
   - Cache hit ratio
   - Database size
   - Deadlocks

### Import Dashboards

**Via Grafana UI:**

1. Login to Grafana (http://localhost:3000)
2. Click **+** → **Import**
3. Upload JSON file from `infra/monitoring/grafana/dashboards/`
4. Select **Prometheus** as datasource
5. Click **Import**

**Via API:**

```bash
for dashboard in infra/monitoring/grafana/dashboards/*.json; do
  curl -X POST http://admin:password@localhost:3000/api/dashboards/db \
    -H "Content-Type: application/json" \
    -d @"$dashboard"
done
```

### Custom Dashboards

Create custom dashboards using PromQL queries:

**Example: Request rate by endpoint**

```promql
sum(rate(http_requests_total{job="flowguard-api"}[5m])) by (endpoint)
```

**Example: Error rate percentage**

```promql
(sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))) * 100
```

---

## Alerts

### Critical Alerts

**HighErrorRate**
- **Threshold:** >5% error rate for 5 minutes
- **Action:** Check API logs, recent deployments
- **Runbook:** `docs/runbooks/high-error-rate.md`

**APIDown**
- **Threshold:** API unreachable for 2 minutes
- **Action:** Check pod status, restart if needed
- **Runbook:** `docs/runbooks/api-down.md`

**DatabaseDown**
- **Threshold:** Database unreachable for 1 minute
- **Action:** Check PostgreSQL pod, connection string
- **Runbook:** `docs/runbooks/database-down.md`

**DatabasePoolExhausted**
- **Threshold:** >5 connections waiting for 2 minutes
- **Action:** Increase pool size or scale API
- **Runbook:** `docs/runbooks/database-pool.md`

### Warning Alerts

**HighResponseTime**
- **Threshold:** p95 >1s for 5 minutes
- **Action:** Check slow queries, optimize endpoints

**HighQueueDepth**
- **Threshold:** >1000 jobs waiting for 10 minutes
- **Action:** Scale workers or investigate job failures

**HighDatabaseConnections**
- **Threshold:** >80% of max connections for 5 minutes
- **Action:** Review connection usage, consider pooling

**LowRedisHitRate**
- **Threshold:** <80% hit rate for 10 minutes
- **Action:** Review cache keys, increase TTL

### Alert Silencing

**Silence an alert:**

```bash
# Via AlertManager UI
kubectl port-forward -n flowguard svc/alertmanager-service 9093:9093
# Visit http://localhost:9093/#/silences

# Via API
curl -X POST http://localhost:9093/api/v1/silences \
  -H "Content-Type: application/json" \
  -d '{
    "matchers": [{"name": "alertname", "value": "HighErrorRate"}],
    "startsAt": "2026-04-29T10:00:00Z",
    "endsAt": "2026-04-29T12:00:00Z",
    "comment": "Planned maintenance"
  }'
```

---

## Troubleshooting

### Prometheus Not Scraping Targets

**Check target status:**

```bash
kubectl port-forward -n flowguard svc/prometheus-service 9090:9090
# Visit http://localhost:9090/targets
```

**Common issues:**
- Service not exposing `/metrics` endpoint
- Network policy blocking access
- Pod not labeled correctly

**Fix:**

```bash
# Check if service has /metrics
kubectl exec -it deployment/api -n flowguard -- curl localhost:3001/metrics

# Check service labels
kubectl get pods -n flowguard --show-labels
```

### Grafana Not Showing Data

**Check datasource:**

1. Grafana → Configuration → Data Sources
2. Click **Prometheus**
3. Click **Test** button
4. Should show "Data source is working"

**If failing:**

```bash
# Check Prometheus service
kubectl get svc prometheus-service -n flowguard

# Test from Grafana pod
kubectl exec -it deployment/grafana -n flowguard -- \
  curl http://prometheus-service:9090/api/v1/query?query=up
```

### Alerts Not Firing

**Check alert rules:**

```bash
kubectl port-forward -n flowguard svc/prometheus-service 9090:9090
# Visit http://localhost:9090/alerts
```

**Check AlertManager:**

```bash
kubectl port-forward -n flowguard svc/alertmanager-service 9093:9093
# Visit http://localhost:9093/#/alerts
```

**Common issues:**
- Alert rule syntax error
- Threshold not met
- AlertManager not configured
- Slack webhook invalid

### High Prometheus Memory Usage

**Reduce retention:**

```bash
kubectl edit deployment prometheus -n flowguard
# Change --storage.tsdb.retention.time=30d to 15d
```

**Reduce scrape frequency:**

```bash
kubectl edit configmap prometheus-config -n flowguard
# Change scrape_interval: 15s to 30s
```

---

## Best Practices

### 1. Alert Fatigue Prevention

- Set appropriate thresholds (not too sensitive)
- Use `for` duration to avoid flapping
- Group related alerts
- Use inhibition rules

### 2. Dashboard Organization

- Create role-specific dashboards (SRE, Dev, Business)
- Use consistent color schemes
- Add annotations for deployments
- Include links to runbooks

### 3. Metric Naming

- Follow Prometheus naming conventions
- Use consistent labels
- Add units to metric names (e.g., `_seconds`, `_bytes`)

### 4. Data Retention

- **Short-term** (1-7 days): High resolution (15s)
- **Medium-term** (7-30 days): Medium resolution (1m)
- **Long-term** (30+ days): Low resolution (5m) or archive

### 5. Security

- Enable authentication on Grafana
- Restrict Prometheus access
- Use TLS for external access
- Rotate credentials regularly

---

## Metrics Reference

### API Metrics

| Metric | Type | Description |
|--------|------|-------------|
| `http_requests_total` | Counter | Total HTTP requests |
| `http_request_duration_seconds` | Histogram | Request duration |
| `http_active_connections` | Gauge | Active connections |
| `http_requests_in_flight` | Gauge | In-flight requests |

### Worker Metrics

| Metric | Type | Description |
|--------|------|-------------|
| `bullmq_jobs_completed_total` | Counter | Completed jobs |
| `bullmq_jobs_failed_total` | Counter | Failed jobs |
| `bullmq_queue_waiting` | Gauge | Jobs waiting |
| `bullmq_queue_active` | Gauge | Jobs processing |
| `bullmq_job_duration_seconds` | Histogram | Job duration |

### Database Metrics

| Metric | Type | Description |
|--------|------|-------------|
| `pg_stat_database_numbackends` | Gauge | Active connections |
| `pg_stat_database_xact_commit` | Counter | Committed transactions |
| `pg_stat_database_blks_hit` | Counter | Cache hits |
| `pg_stat_database_deadlocks` | Counter | Deadlocks |

---

## Support

- **Documentation**: `docs/MONITORING.md`
- **Runbooks**: `docs/runbooks/`
- **Issues**: GitHub Issues
- **Slack**: #flowguard-ops

---

**Last Updated**: 2026-04-29  
**Version**: 1.0.0
