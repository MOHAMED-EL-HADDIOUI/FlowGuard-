'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle,
  Clock,
  TrendingUp,
  Zap,
  Settings
} from 'lucide-react';
import fetcher, { API_URL } from '../../../lib/fetcher';
import { formatTimeAgo } from '../../../lib/utils';
import type { LucideIcon } from 'lucide-react';

interface EndpointSummary {
  id: string;
  method: string;
  path: string;
  requestCount?: number;
  hasBreakingChanges?: boolean;
}

interface ServiceChange {
  id: string;
  endpoint: string;
  detectedAt: string;
  severity: string;
  description: string;
}

export default function ServiceDetailPage() {
  const params = useParams();
  const serviceId = params.id as string;
  const [selectedTab, setSelectedTab] = useState<'endpoints' | 'changes' | 'alerts'>('endpoints');

  const { data: service, error, isLoading } = useSWR(
    serviceId ? `${API_URL}/v1/services/${serviceId}` : null,
    fetcher
  );

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="h-10 bg-white/5 rounded-lg animate-pulse w-64" />
        <div className="glass rounded-2xl p-6 h-96 animate-pulse" />
      </div>
    );
  }

  if (error || !service) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="glass p-8 rounded-2xl text-center max-w-md">
          <AlertTriangle className="mx-auto h-12 w-12 text-red-400 mb-4" />
          <h2 className="text-xl font-bold mb-2">Service Not Found</h2>
          <p className="text-muted-foreground mb-4">
            The service you&apos;re looking for doesn&apos;t exist or you don&apos;t have access to it.
          </p>
          <Link
            href="/services"
            className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
          >
            <ArrowLeft size={16} />
            Back to Services
          </Link>
        </div>
      </div>
    );
  }

  const healthScore = service.healthScore || 85;
  const isHealthy = healthScore >= 80;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link
          href="/services"
          className="p-2 hover:bg-white/10 rounded-lg transition-colors"
          aria-label="Back to services"
        >
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1">
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">
            {service.name}
          </h1>
          <p className="text-muted-foreground mt-1">
            {service.description || 'No description provided'}
          </p>
        </div>
        <Link
          href={`/services/${serviceId}/settings`}
          className="p-2 hover:bg-white/10 rounded-lg transition-colors"
          aria-label="Service settings"
        >
          <Settings size={20} />
        </Link>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          title="Health Score"
          value={`${healthScore}%`}
          icon={isHealthy ? CheckCircle : AlertTriangle}
          trend={isHealthy ? 'Healthy' : 'Needs attention'}
          trendUp={isHealthy}
          variant={isHealthy ? 'success' : 'warning'}
        />
        <StatCard
          title="Endpoints"
          value={service.endpointCount || 0}
          icon={Zap}
          trend="+2 this week"
          trendUp={true}
        />
        <StatCard
          title="Breaking Changes (30d)"
          value={service.breakingChanges30d || 0}
          icon={AlertTriangle}
          trend={service.breakingChanges30d > 0 ? 'Requires review' : 'All clear'}
          trendUp={service.breakingChanges30d === 0}
          variant={service.breakingChanges30d > 0 ? 'warning' : 'success'}
        />
        <StatCard
          title="Last Seen"
          value={service.lastSeenAt ? formatTimeAgo(service.lastSeenAt) : 'Never'}
          icon={Clock}
          trend={service.lastSeenAt ? 'Active' : 'Inactive'}
          trendUp={!!service.lastSeenAt}
        />
      </div>

      {/* Tabs */}
      <div className="glass rounded-2xl overflow-hidden">
        <div className="border-b border-white/10">
          <nav className="flex" role="tablist">
            {[
              { id: 'endpoints', label: 'Endpoints', icon: Zap },
              { id: 'changes', label: 'Recent Changes', icon: TrendingUp },
              { id: 'alerts', label: 'Alert Rules', icon: AlertTriangle },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setSelectedTab(tab.id as 'endpoints' | 'changes' | 'alerts')}
                  role="tab"
                  aria-selected={selectedTab === tab.id}
                  className={`flex items-center gap-2 px-6 py-4 text-sm font-medium transition-colors border-b-2 ${
                    selectedTab === tab.id
                      ? 'border-white text-white'
                      : 'border-transparent text-muted-foreground hover:text-white hover:border-white/20'
                  }`}
                >
                  <Icon size={18} aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-6" role="tabpanel">
          {selectedTab === 'endpoints' && <EndpointsTab serviceId={serviceId} />}
          {selectedTab === 'changes' && <ChangesTab serviceId={serviceId} />}
          {selectedTab === 'alerts' && <AlertsTab />}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  icon: Icon,
  trend,
  trendUp,
  variant = 'default',
}: {
  title: string;
  value: string | number;
  icon: LucideIcon;
  trend: string;
  trendUp: boolean;
  variant?: 'default' | 'success' | 'warning' | 'error';
}) {
  const variantStyles = {
    default: 'text-blue-400',
    success: 'text-green-400',
    warning: 'text-yellow-400',
    error: 'text-red-400',
  };

  return (
    <div className="glass p-5 rounded-2xl flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
          {title}
        </span>
        <Icon className={variantStyles[variant]} size={20} aria-hidden="true" />
      </div>
      <div className="text-2xl font-bold">{value}</div>
      <div className={`text-xs font-medium ${trendUp ? 'text-green-400' : 'text-red-400'}`}>
        {trend}
      </div>
    </div>
  );
}

function EndpointsTab({ serviceId }: { serviceId: string }) {
  const { data, isLoading } = useSWR<{ endpoints: EndpointSummary[] }>(
    `${API_URL}/v1/services/${serviceId}/endpoints`,
    fetcher
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 bg-white/5 rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  const endpoints: EndpointSummary[] = data?.endpoints ?? [];

  if (endpoints.length === 0) {
    return (
      <div className="text-center py-12">
        <Zap className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">No endpoints discovered yet</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {endpoints.map((endpoint) => (
        <div
          key={endpoint.id}
          className="p-4 rounded-xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 bg-blue-500/10 text-blue-400 rounded text-xs font-bold">
                {endpoint.method}
              </span>
              <code className="text-sm font-mono">{endpoint.path}</code>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm text-muted-foreground">
                {endpoint.requestCount || 0} requests
              </span>
              {endpoint.hasBreakingChanges ? (
                <AlertTriangle className="text-red-400" size={16} />
              ) : (
                <CheckCircle className="text-green-400" size={16} />
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ChangesTab({ serviceId }: { serviceId: string }) {
  const { data, isLoading } = useSWR<{ changes: ServiceChange[] }>(
    `${API_URL}/v1/services/${serviceId}/changes`,
    fetcher
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 bg-white/5 rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  const changes: ServiceChange[] = data?.changes ?? [];

  if (changes.length === 0) {
    return (
      <div className="text-center py-12">
        <TrendingUp className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">No recent changes detected</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {changes.map((change) => (
        <div
          key={change.id}
          className="p-4 rounded-xl bg-white/5 border border-white/5"
        >
          <div className="flex items-start justify-between mb-2">
            <div>
              <h4 className="font-medium">{change.endpoint}</h4>
              <p className="text-sm text-muted-foreground">
                {formatTimeAgo(change.detectedAt)}
              </p>
            </div>
            <span
              className={`px-2 py-1 rounded text-xs font-bold ${
                change.severity === 'CRITICAL'
                  ? 'bg-red-500/10 text-red-400'
                  : change.severity === 'HIGH'
                  ? 'bg-orange-500/10 text-orange-400'
                  : 'bg-yellow-500/10 text-yellow-400'
              }`}
            >
              {change.severity}
            </span>
          </div>
          <p className="text-sm">{change.description}</p>
        </div>
      ))}
    </div>
  );
}

function AlertsTab() {
  return (
    <div className="text-center py-12">
      <AlertTriangle className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
      <p className="text-muted-foreground mb-4">
        Alert configuration coming soon
      </p>
      <Link
        href="/settings/notifications"
        className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
      >
        Configure Global Alerts
      </Link>
    </div>
  );
}
