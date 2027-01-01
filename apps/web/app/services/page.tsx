'use client';

import useSWR from 'swr';
import Link from 'next/link';
import { useOrganization } from '@clerk/nextjs';
import { Search, Plus, AlertTriangle, Zap, Server } from 'lucide-react';
import { cn, formatTimeAgo } from '../../lib/utils';
import { OnboardingCard } from '../../components/onboarding-card';

import fetcher, { API_URL } from '../../lib/fetcher';

interface ServiceSummary {
  id: string;
  name: string;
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

export default function ServicesPage() {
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

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="animate-pulse space-y-4">
          <div className="h-10 bg-accent/20 rounded-md w-1/4" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-48 bg-accent/10 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Services</h1>
          <p className="text-muted-foreground mt-2">
            Unable to load services. The API server may not be running.
          </p>
        </div>
        <div className="glass p-8 rounded-2xl text-center">
          <Server className="mx-auto h-12 w-12 text-yellow-500 mb-4" />
          <h2 className="text-xl font-bold mb-2">Connection Error</h2>
          <p className="text-muted-foreground mb-4">
            Start the API server with <code className="bg-accent px-2 py-1 rounded">pnpm --filter api dev</code>
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }


  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Services</h1>
          <p className="text-muted-foreground mt-2">
            Monitoring {services.length} active microservices in your fleet.
          </p>
        </div>
        <div className="flex gap-3">
          <div className="relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-foreground transition-colors" size={16} />
            <input
              type="text"
              placeholder="Search services..." aria-label="Search services"
              className="bg-card/50 border border-border rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring transition-all w-full sm:w-64"
            />
          </div>
          <button className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors shadow-lg shadow-white/5">
            <Plus size={16} />
            Add Service
          </button>
        </div>
      </div>

      {/* Service Stats Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="glass p-5 rounded-2xl flex flex-col gap-1">
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Total Services</span>
          <span className="text-2xl font-bold">{services.length}</span>
        </div>
        <div className="glass p-5 rounded-2xl flex flex-col gap-1">
          <span className="text-xs font-bold text-red-400 uppercase tracking-wider">Breaking Changes</span>
          <span className="text-2xl font-bold text-red-500">
            {services.reduce((acc, service) => acc + (service.breakingChanges30d || 0), 0)}
          </span>
        </div>
        <div className="glass p-5 rounded-2xl flex flex-col gap-1">
          <span className="text-xs font-bold text-green-400 uppercase tracking-wider">Fleet Health</span>
          <span className="text-2xl font-bold text-green-500">
            {services.length > 0 
              ? `${Math.round((services.filter((service) => !service.breakingChanges30d || service.breakingChanges30d === 0).length / services.length) * 100)}%`
              : '100%'
            }
          </span>
        </div>
        <div className="glass p-5 rounded-2xl flex flex-col gap-1">
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Total Endpoints</span>
          <span className="text-2xl font-bold">
            {services.reduce((acc, service) => acc + (service.endpointCount || 0), 0)}
          </span>
        </div>
      </div>

      {/* Services Grid */}
      {services.length === 0 ? (
        <OnboardingCard data={data.onboarding} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {services.map((svc) => (
            <Link
              key={svc.id}
              href={`/services/${svc.id}`}
              className="group block glass p-6 rounded-2xl transition-all hover:bg-white/5 hover:-translate-y-1"
            >
              <div className="flex justify-between items-start mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400 group-hover:bg-blue-500 group-hover:text-black transition-colors duration-300">
                    <Zap size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg group-hover:text-white transition-colors">{svc.name}</h3>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]" />
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-tighter">Production Active</span>
                    </div>
                  </div>
                </div>
                <svg className="w-5 h-5 text-muted-foreground group-hover:translate-x-1 group-hover:text-foreground transition-all" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-white/5 p-3 rounded-lg border border-white/5">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Endpoints</div>
                  <div className="text-lg font-bold">{svc.endpointCount || 0}</div>
                </div>
                <div className="bg-white/5 p-3 rounded-lg border border-white/5">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Risk Score</div>
                  <div className={cn(
                    "text-lg font-bold",
                    (svc.breakingChanges30d || 0) > 0 ? "text-red-400" : "text-green-400"
                  )}>
                    {(svc.breakingChanges30d || 0) > 5 ? 'High' : (svc.breakingChanges30d || 0) > 0 ? 'Medium' : 'Low'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground pt-4 border-t border-white/5">
                <span>Updated {formatTimeAgo(svc.lastSeenAt)}</span>
                <div className="flex items-center gap-1 text-red-500/80">
                  <AlertTriangle size={12} />
                  <span>{svc.breakingChanges30d || 0} issues</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
