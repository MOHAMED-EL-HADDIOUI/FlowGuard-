#!/bin/bash
set -e

# FlowGuard Monitoring Stack Deployment Script
# Deploys Prometheus, Grafana, and AlertManager to Kubernetes

NAMESPACE="flowguard"

echo "🔍 Deploying FlowGuard Monitoring Stack"
echo ""

# Check if kubectl is available
if ! command -v kubectl &> /dev/null; then
    echo "❌ kubectl is not installed"
    exit 1
fi

# Check if connected to cluster
if ! kubectl cluster-info &> /dev/null; then
    echo "❌ Not connected to a Kubernetes cluster"
    exit 1
fi

echo "✅ Connected to cluster: $(kubectl config current-context)"
echo ""

# Create namespace if it doesn't exist
echo "📦 Ensuring namespace exists..."
kubectl apply -f ../k8s/namespace.yaml

# Deploy Prometheus
echo "📊 Deploying Prometheus..."
kubectl apply -f prometheus.yaml

# Wait for Prometheus to be ready
echo "⏳ Waiting for Prometheus to be ready..."
kubectl wait --for=condition=available deployment/prometheus -n $NAMESPACE --timeout=300s
echo "✅ Prometheus is ready"
echo ""

# Deploy AlertManager
echo "🚨 Deploying AlertManager..."
kubectl apply -f alertmanager.yaml

# Wait for AlertManager to be ready
echo "⏳ Waiting for AlertManager to be ready..."
kubectl wait --for=condition=available deployment/alertmanager -n $NAMESPACE --timeout=300s
echo "✅ AlertManager is ready"
echo ""

# Deploy Grafana
echo "📈 Deploying Grafana..."
kubectl apply -f grafana.yaml

# Wait for Grafana to be ready
echo "⏳ Waiting for Grafana to be ready..."
kubectl wait --for=condition=available deployment/grafana -n $NAMESPACE --timeout=300s
echo "✅ Grafana is ready"
echo ""

# Display status
echo "📊 Monitoring Stack Status:"
kubectl get pods -n $NAMESPACE -l 'app in (prometheus,grafana,alertmanager)'
echo ""
kubectl get services -n $NAMESPACE -l 'app in (prometheus,grafana,alertmanager)'
echo ""

# Display access information
echo "🌐 Access Information:"
echo ""
echo "Prometheus:"
echo "  kubectl port-forward -n $NAMESPACE svc/prometheus-service 9090:9090"
echo "  Then visit: http://localhost:9090"
echo ""
echo "Grafana:"
echo "  kubectl port-forward -n $NAMESPACE svc/grafana-service 3000:3000"
echo "  Then visit: http://localhost:3000"
echo "  Default credentials: admin / (check grafana-secrets)"
echo ""
echo "AlertManager:"
echo "  kubectl port-forward -n $NAMESPACE svc/alertmanager-service 9093:9093"
echo "  Then visit: http://localhost:9093"
echo ""

echo "✅ Monitoring stack deployment complete!"
echo ""
echo "📝 Next steps:"
echo "1. Update AlertManager config with your Slack webhook and PagerDuty key"
echo "2. Change Grafana admin password"
echo "3. Import dashboards from infra/monitoring/grafana/dashboards/"
echo "4. Configure Ingress for external access (optional)"
