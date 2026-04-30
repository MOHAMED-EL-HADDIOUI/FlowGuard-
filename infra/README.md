# FlowGuard Infrastructure

This directory contains all infrastructure-as-code and deployment configurations for FlowGuard.

## Directory Structure

```
infra/
├── docker/              # Dockerfiles for each service
│   ├── Dockerfile.api
│   ├── Dockerfile.worker
│   └── Dockerfile.web
└── k8s/                 # Kubernetes manifests
    ├── namespace.yaml
    ├── configmap.yaml
    ├── secrets.yaml
    ├── postgres.yaml
    ├── redis.yaml
    ├── api-deployment.yaml
    ├── worker-deployment.yaml
    ├── web-deployment.yaml
    ├── hpa.yaml
    ├── pdb.yaml
    ├── ingress.yaml
    └── deploy.sh
```

## Quick Start

### Docker Compose (Development/Small Production)

```bash
# Build and start all services
make docker-build
make docker-up

# View logs
make docker-logs

# Stop services
make docker-down
```

### Kubernetes (Production)

```bash
# Deploy to Kubernetes
make k8s-deploy

# Check status
make k8s-status

# View logs
make k8s-logs-api
make k8s-logs-worker
make k8s-logs-web
```

## Deployment Targets

### Local Development
- Docker Compose with local PostgreSQL and Redis
- Hot reload enabled
- Debug logging

### Staging
- Kubernetes cluster
- Managed PostgreSQL and Redis
- Auto-scaling enabled (2-10 replicas)
- SSL via Let's Encrypt

### Production
- Kubernetes cluster
- High-availability PostgreSQL (RDS/Cloud SQL)
- Redis cluster (ElastiCache/Memorystore)
- Auto-scaling enabled (2-10 replicas)
- SSL via Let's Encrypt
- Monitoring and alerting

## Configuration

### Environment Variables

See `.env.production.example` for all required variables.

**Critical variables:**
- `POSTGRES_PASSWORD` - Strong password (32+ chars)
- `REDIS_PASSWORD` - Strong password (32+ chars)
- `CLERK_SECRET_KEY` - From Clerk dashboard
- `WEBHOOK_SECRET` - Random string (32+ chars)

### Secrets Management

**Never commit secrets to git!**

Use one of these methods:
1. **kubectl secrets** - For simple deployments
2. **Sealed Secrets** - For GitOps workflows
3. **External Secrets Operator** - For cloud secret managers (AWS Secrets Manager, GCP Secret Manager, Azure Key Vault)

## Scaling

### Horizontal Scaling

Auto-scaling is configured via HPA (Horizontal Pod Autoscaler):
- **API**: 2-10 replicas based on CPU/memory
- **Worker**: 2-10 replicas based on CPU/memory
- **Web**: 2-8 replicas based on CPU/memory

Manual scaling:
```bash
make k8s-scale-api REPLICAS=5
make k8s-scale-worker REPLICAS=5
```

### Vertical Scaling

Update resource limits in deployment YAML files:
```yaml
resources:
  requests:
    memory: "512Mi"
    cpu: "500m"
  limits:
    memory: "1Gi"
    cpu: "2000m"
```

## Monitoring

### Health Checks

- **API**: `GET /health` (liveness), `GET /health/ready` (readiness)
- **Web**: `GET /api/health`

### Metrics

OpenTelemetry is pre-configured. Set these environment variables:
```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
SERVICE_NAME=flowguard-api
```

### Recommended Stack

- **Prometheus** - Metrics collection
- **Grafana** - Visualization
- **Loki** - Log aggregation
- **Jaeger** - Distributed tracing

## Database

### Migrations

```bash
# Run migrations
make db-migrate

# Create new migration
make db-migrate-create

# Rollback
make db-migrate-rollback
```

### Backups

**Automated backups** (recommended):
- AWS RDS: 30-day retention
- GCP Cloud SQL: 30-day retention
- Azure Database: 30-day retention

**Manual backups**:
```bash
# Backup
kubectl exec -it postgres-0 -n flowguard -- pg_dump -U flowguard flowguard > backup.sql

# Restore
kubectl exec -i postgres-0 -n flowguard -- psql -U flowguard flowguard < backup.sql
```

## CI/CD

GitHub Actions workflows are configured in `.github/workflows/`:

- **ci-cd.yml** - Main pipeline (build, test, deploy)
- **pr-checks.yml** - Pull request validation
- **migrations.yml** - Database migration workflow

### Required Secrets

Configure these in GitHub repository settings:

- `KUBE_CONFIG_STAGING` - Kubeconfig for staging cluster
- `KUBE_CONFIG_PRODUCTION` - Kubeconfig for production cluster
- `CODECOV_TOKEN` - Codecov upload token
- `SLACK_WEBHOOK` - Slack notifications

## Security

### Checklist

- [ ] Strong passwords (32+ chars)
- [ ] Secrets in environment variables (not code)
- [ ] HTTPS enabled with valid SSL
- [ ] CORS restricted to specific origins
- [ ] Rate limiting enabled
- [ ] Database backups automated
- [ ] Monitoring and alerting configured
- [ ] Security headers configured (Helmet)
- [ ] Dependencies scanned (Trivy, npm audit)

### Network Policies

Kubernetes network policies restrict traffic between pods:
- API can access PostgreSQL and Redis
- Worker can access PostgreSQL and Redis
- Web can access API only
- External traffic only via Ingress

## Troubleshooting

### Common Issues

**Pods CrashLooping**
```bash
kubectl logs <pod-name> -n flowguard
kubectl describe pod <pod-name> -n flowguard
```

**Database Connection Failed**
```bash
kubectl exec -it postgres-0 -n flowguard -- psql -U flowguard -d flowguard -c "SELECT 1"
```

**High Memory Usage**
```bash
kubectl top pods -n flowguard
```

### Debug Mode

Enable debug logging:
```bash
kubectl edit configmap flowguard-config -n flowguard
# Set LOG_LEVEL=debug
kubectl rollout restart deployment/api -n flowguard
```

## Support

- **Documentation**: `docs/DEPLOYMENT.md`
- **Issues**: GitHub Issues
- **Slack**: #flowguard-ops

---

**Last Updated**: 2026-04-29
