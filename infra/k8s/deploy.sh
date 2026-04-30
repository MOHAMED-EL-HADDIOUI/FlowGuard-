#!/bin/bash
set -e

# FlowGuard Kubernetes Deployment Script
# Usage: ./deploy.sh [environment] [version]
# Example: ./deploy.sh production v1.0.0

ENVIRONMENT=${1:-production}
VERSION=${2:-latest}
NAMESPACE="flowguard"

echo "🚀 Deploying FlowGuard to Kubernetes"
echo "Environment: $ENVIRONMENT"
echo "Version: $VERSION"
echo "Namespace: $NAMESPACE"
echo ""

# Check if kubectl is installed
if ! command -v kubectl &> /dev/null; then
    echo "❌ kubectl is not installed. Please install kubectl first."
    exit 1
fi

# Check if connected to cluster
if ! kubectl cluster-info &> /dev/null; then
    echo "❌ Not connected to a Kubernetes cluster. Please configure kubectl."
    exit 1
fi

echo "✅ Connected to cluster: $(kubectl config current-context)"
echo ""

# Create namespace if it doesn't exist
echo "📦 Creating namespace..."
kubectl apply -f infra/k8s/namespace.yaml

# Apply ConfigMap
echo "⚙️  Applying ConfigMap..."
kubectl apply -f infra/k8s/configmap.yaml

# Apply Secrets (ensure secrets are created separately for security)
echo "🔐 Checking secrets..."
if kubectl get secret flowguard-secrets -n $NAMESPACE &> /dev/null; then
    echo "✅ Secrets already exist"
else
    echo "⚠️  WARNING: Secrets not found. Please create secrets manually:"
    echo "   kubectl create secret generic flowguard-secrets \\"
    echo "     --from-literal=postgres-password=YOUR_PASSWORD \\"
    echo "     --from-literal=redis-password=YOUR_PASSWORD \\"
    echo "     --from-literal=clerk-secret-key=YOUR_KEY \\"
    echo "     --from-literal=clerk-publishable-key=YOUR_KEY \\"
    echo "     --from-literal=webhook-secret=YOUR_SECRET \\"
    echo "     -n $NAMESPACE"
    echo ""
    read -p "Continue without secrets? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
    fi
fi

# Deploy PostgreSQL
echo "🐘 Deploying PostgreSQL..."
kubectl apply -f infra/k8s/postgres.yaml

# Deploy Redis
echo "📮 Deploying Redis..."
kubectl apply -f infra/k8s/redis.yaml

# Wait for databases to be ready
echo "⏳ Waiting for databases to be ready..."
kubectl wait --for=condition=ready pod -l app=postgres -n $NAMESPACE --timeout=300s
kubectl wait --for=condition=ready pod -l app=redis -n $NAMESPACE --timeout=300s
echo "✅ Databases are ready"
echo ""

# Deploy API
echo "🔧 Deploying API..."
kubectl apply -f infra/k8s/api-deployment.yaml

# Wait for API to be ready
echo "⏳ Waiting for API to be ready..."
kubectl wait --for=condition=available deployment/api -n $NAMESPACE --timeout=300s
echo "✅ API is ready"
echo ""

# Deploy Worker
echo "⚙️  Deploying Worker..."
kubectl apply -f infra/k8s/worker-deployment.yaml

# Deploy Web
echo "🌐 Deploying Web..."
kubectl apply -f infra/k8s/web-deployment.yaml

# Wait for all deployments
echo "⏳ Waiting for all deployments to be ready..."
kubectl wait --for=condition=available deployment/worker -n $NAMESPACE --timeout=300s
kubectl wait --for=condition=available deployment/web -n $NAMESPACE --timeout=300s
echo "✅ All deployments are ready"
echo ""

# Apply HPA
echo "📊 Applying Horizontal Pod Autoscalers..."
kubectl apply -f infra/k8s/hpa.yaml

# Apply PDB
echo "🛡️  Applying Pod Disruption Budgets..."
kubectl apply -f infra/k8s/pdb.yaml

# Apply Ingress
echo "🌍 Applying Ingress..."
kubectl apply -f infra/k8s/ingress.yaml

echo ""
echo "✅ Deployment complete!"
echo ""
echo "📊 Deployment status:"
kubectl get pods -n $NAMESPACE
echo ""
kubectl get services -n $NAMESPACE
echo ""
kubectl get ingress -n $NAMESPACE
echo ""
echo "🔍 To view logs:"
echo "   kubectl logs -f deployment/api -n $NAMESPACE"
echo "   kubectl logs -f deployment/worker -n $NAMESPACE"
echo "   kubectl logs -f deployment/web -n $NAMESPACE"
echo ""
echo "🔄 To rollback:"
echo "   kubectl rollout undo deployment/api -n $NAMESPACE"
echo "   kubectl rollout undo deployment/worker -n $NAMESPACE"
echo "   kubectl rollout undo deployment/web -n $NAMESPACE"
