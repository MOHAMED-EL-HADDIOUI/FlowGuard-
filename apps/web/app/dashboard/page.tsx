'use client';

import useSWR from 'swr';
import Link from 'next/link';
import { useOrganization } from '@clerk/nextjs';
import { Activity, TrendingUp, AlertTriangle, CheckCircle, Server, Zap, Shield, Clock, type LucideIcon } from 'lucide-react';
import { cn, formatTimeAgo } from '../../lib/utils';
import { OnboardingCard } from '../../components/onboarding-card';

import fetcher, { API_URL } from '../../lib/fetcher';

interface ServiceSummary {
  id: string;
  name: string;
  language?: string | null;
  lastSeenAt?: string | null;
  endpointCount?: number;
  breakingChanges30d?: number;
}

interface ServicesResponse {
  services: ServiceSummary[];
  onboarding: {
    status: string;
    steps: Array<{ id: string; label: string; completed: boolean }>;
    quickStart: Record<string, string>;
  };
}

export default function DashboardPage() {
  const { organization } = useOrganization();
  const orgId = organization?.id;
  const { data, error, isLoading } = useSWR<ServicesResponse>(
    orgId ? `${API_URL}/v1/organizations/${orgId}/services` : null,
    fetcher,
    {
      onErrorRetry: (error, key, config, revalidate, { retryCount }) => {
        if (retryCount >= 3) return;
        if (error.status === 404 || error.status === 401) return;
        setTimeout(() => revalidate({ retryCount }), 5000);
      },
    }
  );

  if (!organization) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="glass p-8 rounded-2xl text-center max-w-md">
          <h2 className="text-xl font-bold mb-2">No Organization Selected</h2>
          <p className="text-muted-foreground mb-4">Please select or create an organization to continue.</p>
        </div>
      </div>
    );
  }
  const services: ServiceSummary[] = data?.services ?? [];

  // Calculate stats
  const totalEndpoints = services.reduce((acc, service) => acc + (service.endpointCount || 0), 0);
  const breakingChangesCount = services.reduce((acc, service) => acc + (service.breakingChanges30d || 0), 0);
  const healthyServices = services.filter((service) => !service.breakingChanges30d || service.breakingChanges30d === 0).length;
  const healthScore = services.length > 0 ? Math.round((healthyServices / services.length) * 100) : 100;

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 w-1/2">
            <div className="h-10 bg-white/5 rounded-lg animate-pulse w-48" />
            <div className="h-4 bg-white/5 rounded animate-pulse w-64" />
          </div>
          <div className="h-10 bg-white/5 rounded-lg animate-pulse w-32" />
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="glass h-32 rounded-2xl animate-pulse" />
          ))}
        </div>

        <div className="glass rounded-2xl p-6 h-64 animate-pulse">
          <div className="h-6 bg-white/5 rounded w-32 mb-6" />
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-16 bg-white/5 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-8">
        <div className="glass p-8 rounded-2xl text-center">
          <AlertTriangle className="mx-auto h-12 w-12 text-yellow-500 mb-4" />
          <h2 className="text-xl font-bold mb-2">Unable to load dashboard</h2>
          <p className="text-muted-foreground mb-4">
            {error.status === 401 
              ? 'Please sign in to view your dashboard.'
              : 'The API server may not be running. Start it with `pnpm --filter api dev`.'}
          </p>
          <Link 
            href="/services" 
            className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
          >
            <Server size={16} />
            View Services
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Dashboard</h1>
          <p className="text-muted-foreground mt-2">
            Overview of your API contract health and service fleet.
          </p>
        </div>
        <Link
          href="/services"
          className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors shadow-lg shadow-white/5"
        >
          <Activity size={16} />
          View All Services
        </Link>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Services"
          value={services.length}
          icon={Server}
          trend="+2 this week"
          trendUp={true}
        />
        <StatCard
          title="Total Endpoints"
          value={totalEndpoints}
          icon={Zap}
          trend="+12 this week"
          trendUp={true}
        />
        <StatCard
          title="Breaking Changes (30d)"
          value={breakingChangesCount}
          icon={AlertTriangle}
          trend={breakingChangesCount > 0 ? 'Requires attention' : 'All clear'}
          trendUp={breakingChangesCount === 0}
          variant={breakingChangesCount > 0 ? 'warning' : 'success'}
        />
        <StatCard
          title="Fleet Health Score"
          value={`${healthScore}%`}
          icon={Shield}
          trend={healthScore >= 90 ? 'Excellent' : 'Needs improvement'}
          trendUp={healthScore >= 90}
          variant={healthScore >= 90 ? 'success' : healthScore >= 70 ? 'warning' : 'error'}
        />
      </div>

      {/* Services Overview */}
      <div className="glass rounded-2xl p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Activity className="text-blue-400" />
            Active Services
          </h2>
          <Link
            href="/services"
            className="text-sm font-medium text-blue-400 hover:text-blue-300 transition-colors"
          >
            View all →
          </Link>
        </div>

        {services.length === 0 ? (
          data?.onboarding ? (
            <OnboardingCard data={data.onboarding} />
          ) : (
            <div className="rounded-xl border border-white/5 bg-white/5 p-6 text-sm text-muted-foreground" role="status">
              {isLoading
                ? 'Loading onboarding guidance...'
                : error
                  ? 'Unable to load onboarding guidance. Please retry.'
                  : 'No onboarding guidance is available yet.'}
            </div>
          )
        ) : (
          <div className="space-y-4">
            {services.slice(0, 5).map((service) => (
              <Link
                key={service.id}
                href={`/services/${service.id}`}
                className="group flex items-center justify-between p-4 rounded-xl bg-white/5 hover:bg-white/10 transition-all border border-white/5 hover:border-white/10"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-blue-500/10 rounded-lg flex items-center justify-center text-blue-400 group-hover:bg-blue-500 group-hover:text-black transition-colors">
                    <Server size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold group-hover:text-white transition-colors">
                      {service.name}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {service.endpointCount || 0} endpoints · {service.language || 'Unknown'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="hidden md:flex items-center gap-2">
                    <Clock className="text-muted-foreground" size={14} />
                    <span className="text-sm text-muted-foreground">
                      {service.lastSeenAt ? formatTimeAgo(service.lastSeenAt) : 'Never'}
                    </span>
                  </div>
                  {(service.breakingChanges30d ?? 0) > 0 ? (
                    <div className="flex items-center gap-2 text-red-400">
                      <AlertTriangle size={16} />
                      <span className="font-bold">{service.breakingChanges30d ?? 0}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-green-400">
                      <CheckCircle size={16} />
                      <span className="text-sm font-medium">Healthy</span>
                    </div>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Recent Activity */}
      <div className="glass rounded-2xl p-6">
        <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
          <TrendingUp className="text-green-400" />
          Recent Activity
        </h2>
        <div className="text-center py-12 text-muted-foreground">
          <Activity className="mx-auto h-12 w-12 mb-4 opacity-50" />
          <p>Activity feed will appear here as changes are detected.</p>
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
        <Icon className={cn('w-5 h-5', variantStyles[variant])} aria-label={`${title} icon`} />
      </div>
      <div className="text-2xl font-bold">{value}</div>
      <div
        className={cn(
          'text-xs font-medium',
          trendUp ? 'text-green-400' : 'text-red-400'
        )}
      >
        {trend}
      </div>
    </div>
  );
}
