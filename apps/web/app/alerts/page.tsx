'use client';

import { useState } from 'react';

interface AlertRule {
  id: string;
  name: string;
  channel: string;
  min_severity: string;
  serviceName?: string | null;
  config: Record<string, unknown>;
  created_at: string;
}

interface Delivery {
  id: string;
  status: string;
  channel: string;
  severity_max: string;
  attemptCount: number;
  createdAt: string;
}
import useSWR from 'swr';
import { useOrganization } from '@clerk/nextjs';
import { 
  Bell, 
  Plus, 
  Trash2, 
  Settings, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  RefreshCcw, 
  AlertTriangle,
  ExternalLink,
  ChevronRight
} from 'lucide-react';
import { cn, formatTimeAgo } from '../../lib/utils';

import fetcher, { API_URL } from '../../lib/fetcher';

export default function AlertsPage() {
  const { organization } = useOrganization();
  const [activeTab, setActiveTab] = useState<'rules' | 'history'>('rules');
  const orgId = organization?.id;

  const { data: rulesData } = useSWR<{ rules: AlertRule[] }>(
    orgId ? `${API_URL}/v1/organizations/${orgId}/alert-rules` : null,
    fetcher
  );

  const { data: historyData } = useSWR<{ deliveries: Delivery[] }>(
    organization ? `${API_URL}/v1/webhooks/deliveries?limit=50` : null,
    fetcher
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
  const rules = rulesData?.rules ?? [];
  const deliveries = historyData?.deliveries ?? [];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Alerts & Notifications</h1>
          <p className="text-muted-foreground mt-2">
            Manage how your team gets notified about breaking API changes.
          </p>
        </div>
        <button className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors shadow-lg shadow-white/5">
          <Plus size={16} />
          Create Alert Rule
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-white/5 p-1 rounded-xl w-fit">
        <button
          onClick={() => setActiveTab('rules')}
          className={cn(
            "px-6 py-2 rounded-lg text-sm font-bold transition-all",
            activeTab === 'rules' ? "bg-white text-black shadow-lg" : "text-muted-foreground hover:text-white"
          )}
        >
          Alert Rules ({rules.length})
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={cn(
            "px-6 py-2 rounded-lg text-sm font-bold transition-all",
            activeTab === 'history' ? "bg-white text-black shadow-lg" : "text-muted-foreground hover:text-white"
          )}
        >
          Delivery History
        </button>
      </div>

      {activeTab === 'rules' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {rules.length === 0 ? (
            <div className="col-span-full glass p-12 rounded-2xl text-center">
              <Bell className="mx-auto h-12 w-12 text-muted-foreground mb-4 opacity-20" />
              <h2 className="text-xl font-bold mb-2">No alert rules yet</h2>
              <p className="text-muted-foreground mb-6 max-w-md mx-auto">
                Configure your first alert rule to stay updated when breaking changes are detected in your services.
              </p>
              <button className="bg-white text-black px-6 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors">
                Configure Notifications
              </button>
            </div>
          ) : (
            rules.map((rule) => (
              <div key={rule.id} className="glass p-6 rounded-2xl flex flex-col gap-6 relative group overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-0 group-hover:opacity-100 transition-opacity flex gap-2">
                  <button className="p-2 bg-white/5 hover:bg-white/10 rounded-lg text-muted-foreground hover:text-white transition-colors">
                    <Settings size={16} />
                  </button>
                  <button className="p-2 bg-white/5 hover:bg-red-500/10 rounded-lg text-muted-foreground hover:text-red-400 transition-colors">
                    <Trash2 size={16} />
                  </button>
                </div>

                <div className="flex items-start gap-4">
                  <div className={cn(
                    "w-12 h-12 rounded-xl flex items-center justify-center",
                    rule.channel === 'slack' ? "bg-[#4A154B]/20 text-[#4A154B]" :
                    rule.channel === 'pagerduty' ? "bg-[#06AC38]/20 text-[#06AC38]" :
                    rule.channel === 'email' ? "bg-blue-500/20 text-blue-400" :
                    "bg-orange-500/20 text-orange-400"
                  )}>
                    <Bell size={24} />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg">{rule.name}</h3>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {rule.channel}
                      </span>
                      <span className="w-1 h-1 rounded-full bg-white/20" />
                      <span className={cn(
                        "text-xs font-bold uppercase tracking-wider",
                        rule.min_severity === 'critical' ? "text-red-400" : "text-yellow-400"
                      )}>
                        {rule.min_severity}+ severity
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-sm font-medium text-muted-foreground">
                    Target Service: <span className="text-white">{rule.serviceName || 'All Services'}</span>
                  </div>
                  <div className="p-3 bg-black/20 rounded-xl border border-white/5">
                    <div className="text-[10px] font-bold text-muted-foreground uppercase mb-2">Configuration</div>
                    <code className="text-xs text-blue-300 font-mono break-all">
                      {JSON.stringify(rule.config).slice(0, 100)}...
                    </code>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-white/5">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <Clock size={14} />
                    Created {formatTimeAgo(rule.created_at)}
                  </div>
                  <button className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors">
                    Send Test Alert
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="glass rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-white/5 border-b border-white/10">
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Channel</th>
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Severity</th>
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Attempts</th>
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Time</th>
                  <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {deliveries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                      No delivery attempts recorded yet.
                    </td>
                  </tr>
                ) : (
                  deliveries.map((delivery) => (
                    <tr key={delivery.id} className="hover:bg-white/5 transition-colors group">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          {delivery.status === 'sent' ? (
                            <CheckCircle2 className="text-green-500" size={18} />
                          ) : (
                            <XCircle className="text-red-500" size={18} />
                          )}
                          <span className={cn(
                            "text-sm font-bold capitalize",
                            delivery.status === 'sent' ? "text-green-400" : "text-red-400"
                          )}>
                            {delivery.status}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm font-medium capitalize text-white">
                        {delivery.channel}
                      </td>
                      <td className="px-6 py-4">
                        <span className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                          delivery.severity_max === 'CRITICAL' ? "bg-red-500/20 text-red-400" : "bg-yellow-500/20 text-yellow-400"
                        )}>
                          {delivery.severity_max}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-muted-foreground">
                        {delivery.attemptCount} / 3
                      </td>
                      <td className="px-6 py-4 text-sm text-muted-foreground">
                        {formatTimeAgo(delivery.createdAt)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {delivery.status === 'failed' && (
                            <button className="p-2 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 rounded-lg transition-colors" title="Retry">
                              <RefreshCcw size={16} />
                            </button>
                          )}
                          <button className="p-2 bg-white/5 text-muted-foreground hover:text-white rounded-lg transition-colors" title="View Logs">
                            <ExternalLink size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slack Integration Help */}
      <div className="bg-blue-600/10 border border-blue-500/20 rounded-2xl p-6 flex items-start gap-4">
        <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center text-white shrink-0">
          <AlertTriangle size={24} />
        </div>
        <div>
          <h4 className="font-bold text-lg mb-1">Stay ahead of breaking changes</h4>
          <p className="text-muted-foreground text-sm max-w-2xl leading-relaxed">
            FlowGuard&apos;s alerting system monitors every SDK ingestion. If a structural diff exceeds your severity threshold, we&apos;ll immediately dispatch notifications to your preferred channels.
          </p>
          <div className="flex gap-4 mt-4">
            <button className="text-sm font-bold text-blue-400 hover:text-blue-300">Read the Guide</button>
            <button className="text-sm font-bold text-blue-400 hover:text-blue-300">View API Docs</button>
          </div>
        </div>
      </div>
    </div>
  );
}
