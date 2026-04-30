# FlowGuard Makefile
# Common commands for development and deployment

.PHONY: help install dev build test lint format clean docker-build docker-up docker-down k8s-deploy k8s-delete migrate

# Default target
.DEFAULT_GOAL := help

# Colors
BLUE := \033[0;34m
GREEN := \033[0;32m
YELLOW := \033[0;33m
RED := \033[0;31m
NC := \033[0m # No Color

help: ## Show this help message
	@echo "$(BLUE)FlowGuard - Available Commands$(NC)"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  $(GREEN)%-20s$(NC) %s\n", $$1, $$2}'

# Development
install: ## Install dependencies
	@echo "$(BLUE)Installing dependencies...$(NC)"
	pnpm install

dev: ## Start development servers
	@echo "$(BLUE)Starting development servers...$(NC)"
	pnpm dev

build: ## Build all packages
	@echo "$(BLUE)Building packages...$(NC)"
	pnpm build

test: ## Run tests
	@echo "$(BLUE)Running tests...$(NC)"
	pnpm test

test-watch: ## Run tests in watch mode
	@echo "$(BLUE)Running tests in watch mode...$(NC)"
	pnpm test:watch

test-coverage: ## Run tests with coverage
	@echo "$(BLUE)Running tests with coverage...$(NC)"
	pnpm test:coverage

lint: ## Run linter
	@echo "$(BLUE)Running linter...$(NC)"
	pnpm lint

lint-fix: ## Fix linting issues
	@echo "$(BLUE)Fixing linting issues...$(NC)"
	pnpm lint:fix

format: ## Format code
	@echo "$(BLUE)Formatting code...$(NC)"
	pnpm format

format-check: ## Check code formatting
	@echo "$(BLUE)Checking code formatting...$(NC)"
	pnpm format:check

typecheck: ## Run TypeScript type checking
	@echo "$(BLUE)Running type check...$(NC)"
	pnpm typecheck

clean: ## Clean build artifacts and node_modules
	@echo "$(BLUE)Cleaning...$(NC)"
	rm -rf node_modules
	rm -rf apps/*/dist
	rm -rf apps/*/.next
	rm -rf packages/*/dist
	rm -rf coverage
	rm -rf .turbo

# Database
db-migrate: ## Run database migrations
	@echo "$(BLUE)Running migrations...$(NC)"
	pnpm --filter api db:migrate

db-migrate-create: ## Create a new migration
	@echo "$(BLUE)Creating migration...$(NC)"
	@read -p "Migration name: " name; \
	pnpm --filter api db:migrate:create $$name

db-migrate-rollback: ## Rollback last migration
	@echo "$(YELLOW)Rolling back last migration...$(NC)"
	pnpm --filter api db:migrate:rollback

db-seed: ## Seed database
	@echo "$(BLUE)Seeding database...$(NC)"
	pnpm --filter api db:seed

db-reset: ## Reset database
	@echo "$(RED)Resetting database...$(NC)"
	pnpm --filter api db:reset

# Docker Compose
docker-build: ## Build Docker images
	@echo "$(BLUE)Building Docker images...$(NC)"
	docker compose -f docker-compose.prod.yml build

docker-up: ## Start Docker containers
	@echo "$(BLUE)Starting Docker containers...$(NC)"
	docker compose -f docker-compose.prod.yml up -d

docker-down: ## Stop Docker containers
	@echo "$(BLUE)Stopping Docker containers...$(NC)"
	docker compose -f docker-compose.prod.yml down

docker-logs: ## View Docker logs
	@echo "$(BLUE)Viewing Docker logs...$(NC)"
	docker compose -f docker-compose.prod.yml logs -f

docker-ps: ## List Docker containers
	@echo "$(BLUE)Listing Docker containers...$(NC)"
	docker compose -f docker-compose.prod.yml ps

docker-clean: ## Clean Docker resources
	@echo "$(RED)Cleaning Docker resources...$(NC)"
	docker compose -f docker-compose.prod.yml down -v
	docker system prune -f

# Kubernetes
k8s-deploy: ## Deploy to Kubernetes
	@echo "$(BLUE)Deploying to Kubernetes...$(NC)"
	./infra/k8s/deploy.sh production latest

k8s-delete: ## Delete Kubernetes resources
	@echo "$(RED)Deleting Kubernetes resources...$(NC)"
	kubectl delete namespace flowguard

k8s-status: ## Check Kubernetes deployment status
	@echo "$(BLUE)Checking Kubernetes status...$(NC)"
	kubectl get pods -n flowguard
	kubectl get services -n flowguard
	kubectl get ingress -n flowguard

k8s-logs-api: ## View API logs
	@echo "$(BLUE)Viewing API logs...$(NC)"
	kubectl logs -f deployment/api -n flowguard

k8s-logs-worker: ## View Worker logs
	@echo "$(BLUE)Viewing Worker logs...$(NC)"
	kubectl logs -f deployment/worker -n flowguard

k8s-logs-web: ## View Web logs
	@echo "$(BLUE)Viewing Web logs...$(NC)"
	kubectl logs -f deployment/web -n flowguard

k8s-shell-api: ## Open shell in API pod
	@echo "$(BLUE)Opening shell in API pod...$(NC)"
	kubectl exec -it deployment/api -n flowguard -- /bin/sh

k8s-restart-api: ## Restart API deployment
	@echo "$(BLUE)Restarting API...$(NC)"
	kubectl rollout restart deployment/api -n flowguard

k8s-restart-worker: ## Restart Worker deployment
	@echo "$(BLUE)Restarting Worker...$(NC)"
	kubectl rollout restart deployment/worker -n flowguard

k8s-restart-web: ## Restart Web deployment
	@echo "$(BLUE)Restarting Web...$(NC)"
	kubectl rollout restart deployment/web -n flowguard

k8s-scale-api: ## Scale API deployment (usage: make k8s-scale-api REPLICAS=3)
	@echo "$(BLUE)Scaling API to $(REPLICAS) replicas...$(NC)"
	kubectl scale deployment/api --replicas=$(REPLICAS) -n flowguard

k8s-scale-worker: ## Scale Worker deployment (usage: make k8s-scale-worker REPLICAS=3)
	@echo "$(BLUE)Scaling Worker to $(REPLICAS) replicas...$(NC)"
	kubectl scale deployment/worker --replicas=$(REPLICAS) -n flowguard

# Health checks
health-api: ## Check API health
	@echo "$(BLUE)Checking API health...$(NC)"
	curl -f http://localhost:3001/health || echo "$(RED)API is not healthy$(NC)"

health-web: ## Check Web health
	@echo "$(BLUE)Checking Web health...$(NC)"
	curl -f http://localhost:3000/api/health || echo "$(RED)Web is not healthy$(NC)"

health-all: health-api health-web ## Check all services health

# CI/CD
ci: lint typecheck test ## Run CI checks locally

pre-commit: lint-fix format test ## Run pre-commit checks

# Utilities
generate-secrets: ## Generate secure secrets
	@echo "$(BLUE)Generating secrets...$(NC)"
	@echo "POSTGRES_PASSWORD=$$(openssl rand -base64 32)"
	@echo "REDIS_PASSWORD=$$(openssl rand -base64 32)"
	@echo "WEBHOOK_SECRET=$$(openssl rand -base64 32)"

check-env: ## Check required environment variables
	@echo "$(BLUE)Checking environment variables...$(NC)"
	@test -n "$$DATABASE_URL" || echo "$(RED)DATABASE_URL not set$(NC)"
	@test -n "$$REDIS_URL" || echo "$(RED)REDIS_URL not set$(NC)"
	@test -n "$$CLERK_SECRET_KEY" || echo "$(RED)CLERK_SECRET_KEY not set$(NC)"
	@echo "$(GREEN)Environment check complete$(NC)"

version: ## Show version information
	@echo "$(BLUE)FlowGuard Version Information$(NC)"
	@echo "Node: $$(node --version)"
	@echo "pnpm: $$(pnpm --version)"
	@echo "Docker: $$(docker --version)"
	@echo "kubectl: $$(kubectl version --client --short 2>/dev/null || echo 'Not installed')"
