#!/bin/bash
set -e

# FlowGuard Health Check Script
# Usage: ./health-check.sh [environment]

ENVIRONMENT=${1:-local}

echo "🏥 FlowGuard Health Check - $ENVIRONMENT"
echo ""

check_service() {
    local name=$1
    local url=$2

    echo -n "Checking $name... "

    if curl -sf "$url" > /dev/null 2>&1; then
        echo "✅ Healthy"
        return 0
    else
        echo "❌ Unhealthy"
        return 1
    fi
}

case $ENVIRONMENT in
    local)
        API_URL="http://localhost:3001"
        WEB_URL="http://localhost:3000"
        ;;
    staging)
        API_URL="https://staging-api.flowguard.dev"
        WEB_URL="https://staging.flowguard.dev"
        ;;
    production)
        API_URL="https://api.flowguard.dev"
        WEB_URL="https://flowguard.dev"
        ;;
    *)
        echo "Unknown environment: $ENVIRONMENT"
        echo "Usage: $0 [local|staging|production]"
        exit 1
        ;;
esac

# Check services
FAILED=0

check_service "API Health" "$API_URL/health" || FAILED=$((FAILED + 1))
check_service "API Ready" "$API_URL/health/ready" || FAILED=$((FAILED + 1))
check_service "Web Health" "$WEB_URL/api/health" || FAILED=$((FAILED + 1))

echo ""

if [ $FAILED -eq 0 ]; then
    echo "✅ All services healthy"
    exit 0
else
    echo "❌ $FAILED service(s) unhealthy"
    exit 1
fi
