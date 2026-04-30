# FlowGuard Deployment Guide

Complete guide for deploying FlowGuard to production using Docker Compose or Kubernetes.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Docker Compose Deployment](#docker-compose-deployment)
- [Kubernetes Deployment](#kubernetes-deployment)
- [Configuration](#configuration)
- [Database Migrations](#database-migrations)
- [Monitoring & Health Checks](#monitoring--health-checks)
- [Scaling](#scaling)
- [Backup & Recovery](#backup--recovery)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Required Tools

- **Docker**: 24.0+ and Docker Compose 2.0+
- **Kubernetes**: 1.28+ (for K8s deployment)
- **kubectl**: Latest version
- **Node.js**: 20+ (for local development)
- **pnpm**: 9.15.4

### Required Services

- **PostgreSQL**: 16+ (or use provided Docker/K8s setup)
- **Redis**: 7+ (or use provided Docker/K8s setup)
- **Clerk Account**: For authentication ([clerk.com](https://clerk.com))
- **Stripe Account**: For billing (optional, [stripe.com](https://stripe.com))

### Cloud Provider Requirements

Choose one:
- **AWS**: EKS, RDS PostgreSQL, ElastiCache Redis, SES
- **GCP**: GKE, Cloud SQL PostgreSQL, Memorystore Redis
- **Azure**: AKS, Azure Database for PostgreSQL, Azure Cache for Redis
- **DigitalOcean**: Kubernetes, Managed PostgreSQL, Managed Redis

---

## Docker Compose Deployment

### 1. Clone Repository

```bash
git clone https://github.com/your-org/flowguard.git
cd flowguard
```

### 2. Configure Environment

```bash
# Copy production environment template
cp .env.production.example .env.production

# Edit with your values
nano .env.production
```

**Required Variables:**

```bash
# Strong passwords (use: openssl rand -base64 32)
POSTGRES_PASSWORD=your_strong_password_here
REDIS_PASSWORD=your_strong_password_here
WEBHOOK_SECRET=your_webhook_secret_min_32_chars

# Clerk (from clerk.com dashboard)
CLERK_SECRET_KEY=sk_live_xxxxx
CLERK_PUBLISHABLE_KEY=pk_live_xxxxx

# Your domain
ALLOWED_ORIGINS=https://yourdomain.com
NEXT_PUBLIC_API_URL=https://api.yourdomain.com
```

### 3. Build Images

```bash
# Build all services
docker compose -f docker-compose.prod.yml build

# Or build individually
docker compose -f docker-compose.prod.yml build api
docker compose -f docker-compose.prod.yml build worker
docker compose -f docker-compose.prod.yml build web
```

### 4. Start Services

```bash
# Start all services
docker compose -f docker-compose.prod.yml up -d

# Check status
docker compose -f docker-compose.prod.yml ps

# View logs
docker compose -f docker-compose.prod.yml logs -f
```

### 5. Run Database Migrations

```bash
# Run migrations
docker compose -f docker-compose.prod.yml exec api node dist/migrate.js

# Verify
docker compose -f docker-compose.prod.yml exec postgres psql -U flowguard -d flowguard -c "\dt"
```

### 6. Verify Deployment

```bash
# Check API health
curl http://localhost:3001/health

# Check Web health
curl http://localhost:3000/api/health

# Check all services
docker compose -f docker-compose.prod.yml ps
```

---

## Kubernetes Deployment

### 1. Prerequisites

```bash
# Verify cluster connection
kubectl cluster-info

# Install NGINX Ingress Controller (if not installed)
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.10.0/deploy/static/provider/cloud/deploy.yaml
```

### 2. Configure Secrets

**IMPORTANT:** Never commit secrets to git.

```bash
kubectl create secret generic flowguard-secrets \
  --from-literal=postgres-user=flowguard \
  --from-literal=postgres-password=$(openssl rand -base64 32) \
  --from-literal=redis-password=$(openssl rand -base64 32) \
  --from-literal=clerk-secret-key=sk_live_xxxxx \
  --from-literal=clerk-publishable-key=pk_live_xxxxx \
  --from-literal=webhook-secret=$(openssl rand -base64 32) \
  -n flowguard
```

### 3. Deploy

```bash
# Run deployment script
./infra/k8s/deploy.sh production v1.0.0

# Or deploy manually
kubectl apply -f infra/k8s/namespace.yaml
kubectl apply -f infra/k8s/configmap.yaml
kubectl apply -f infra/k8s/postgres.yaml
kubectl apply -f infra/k8s/redis.yaml
kubectl apply -f infra/k8s/api-deployment.yaml
kubectl apply -f infra/k8s/worker-deployment.yaml
kubectl apply -f infra/k8s/web-deployment.yaml
kubectl apply -f infra/k8s/hpa.yaml
kubectl apply -f infra/k8s/pdb.yaml
kubectl apply -f infra/k8s/ingress.yaml
```

### 4. Verify Deployment

```bash
# Check all pods
kubectl get pods -n flowguard

# Check services
kubectl get services -n flowguard

# View logs
kubectl logs -f deployment/api -n flowguard
```

---

## Configuration

See `.env.production.example` for all available variables.

**Critical Variables:**

| Variable | Required | Description |
|----------|----------|-------------|
| `POSTGRES_PASSWORD` | Yes | Strong password (32+ chars) |
| `REDIS_PASSWORD` | Yes | Strong password (32+ chars) |
| `CLERK_SECRET_KEY` | Yes | From Clerk dashboard |
| `WEBHOOK_SECRET` | Yes | Random string (32+ chars) |
| `ALLOWED_ORIGINS` | Yes | Comma-separated domains |

---

## Database Migrations

**Docker Compose:**

```bash
docker compose -f docker-compose.prod.yml exec api node dist/migrate.js
```

**Kubernetes:**

```bash
kubectl exec -it deployment/api -n flowguard -- node dist/migrate.js
```

---

## Monitoring & Health Checks

### Health Endpoints

- **API**: `GET /health` (basic), `GET /health/ready` (detailed)
- **Web**: `GET /api/health`

---

## Scaling

**Docker Compose:**

```bash
docker compose -f docker-compose.prod.yml up -d --scale api=3 --scale worker=3
```

**Kubernetes:**

```bash
kubectl scale deployment api --replicas=5 -n flowguard
```

---

## Backup & Recovery

**Database Backup:**

```bash
# Docker Compose
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U flowguard flowguard > backup.sql

# Kubernetes
kubectl exec -it postgres-0 -n flowguard -- pg_dump -U flowguard flowguard > backup.sql
```

---

## Troubleshooting

### Common Issues

**1. Pods CrashLooping**

```bash
kubectl logs <pod-name> -n flowguard
kubectl describe pod <pod-name> -n flowguard
```

**2. Database Connection Failed**

```bash
kubectl exec -it postgres-0 -n flowguard -- psql -U flowguard -d flowguard -c "SELECT 1"
```

---

## Security Checklist

- [ ] Strong passwords for PostgreSQL and Redis (32+ chars)
- [ ] Webhook secret configured (32+ chars)
- [ ] Clerk production keys (not dev keys)
- [ ] SSL/TLS enabled (HTTPS only)
- [ ] Secrets stored securely (not in git)
- [ ] CORS origins restricted to your domains
- [ ] Rate limiting enabled
- [ ] Database backups automated
- [ ] Monitoring and alerting configured

---

## Next Steps

1. Set up monitoring (Prometheus + Grafana)
2. Configure alerts (PagerDuty/Slack)
3. Automate backups
4. Load testing
5. CI/CD pipeline (see `.github/workflows/`)
