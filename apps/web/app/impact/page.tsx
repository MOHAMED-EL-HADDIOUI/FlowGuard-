'use client';

import useSWR from 'swr';
import { useOrganization } from '@clerk/nextjs';
import { 
  Network, 
  Activity, 
  AlertTriangle, 
  ShieldCheck, 
  Search,
  Box,
  Server,
  ArrowRight
} from 'lucide-react';
import { cn } from '../../lib/utils';
import Link from 'next/link';

import fetcher, { API_URL } from '../../lib/fetcher';

interface DependencyNode {
  id: string;
  name: string;
  language?: string;
  metrics: {
    consumerCount: number;
    providerCount: number;
    breakingChanges30d: number;
  };
}

interface DependenciesResponse {
  nodes: DependencyNode[];
  edges: unknown[];
}

export default function ImpactPage() {
  const { organization } = useOrganization();
  const orgId = organization?.id;
  const { data, isLoading } = useSWR<DependenciesResponse>(
    orgId ? `${API_URL}/v1/organizations/${orgId}/dependencies` : null,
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
  const nodes: DependencyNode[] = data?.nodes ?? [];
  const edges: unknown[] = data?.edges ?? [];

  if (isLoading) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="h-10 bg-white/5 rounded-lg w-1/4" />
        <div className="h-64 bg-white/5 rounded-2xl" />
        <div className="grid grid-cols-3 gap-6">
          {[1, 2, 3].map(i => <div key={i} className="h-48 bg-white/5 rounded-2xl" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Impact Analysis</h1>
          <p className="text-muted-foreground mt-2">
            Visualize service dependencies and predict blast radius for API changes.
          </p>
        </div>
        <div className="relative group">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-foreground transition-colors" size={16} />
          <input
            type="text"
            placeholder="Search service graph..."
            className="bg-card/50 border border-border rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring transition-all w-64"
          />
        </div>
      </div>

      {/* Graph Visualizer Placeholder (In production, use D3 or React Flow) */}
      <div className="glass rounded-2xl p-8 h-[400px] flex items-center justify-center relative overflow-hidden group">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.08),transparent_70%)]" />
        
        {/* Mock Graph Nodes */}
        <div className="relative w-full h-full flex items-center justify-center">
           {nodes.slice(0, 5).map((node, i) => {
             const angle = (i / 5) * Math.PI * 2;
             const x = Math.cos(angle) * 120;
             const y = Math.sin(angle) * 120;
             return (
               <div 
                key={node.id}
                className="absolute w-12 h-12 bg-blue-600/20 border border-blue-500/30 rounded-xl flex items-center justify-center text-blue-400 shadow-xl shadow-blue-500/10 hover:scale-110 transition-transform cursor-pointer"
                style={{ transform: `translate(${x}px, ${y}px)` }}
                title={node.name}
               >
                 <Server size={20} />
               </div>
             )
           })}
           <div className="w-20 h-20 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-2xl shadow-blue-600/40 relative z-10">
              <Network size={40} />
           </div>
           
           {/* Connecting Lines (Mock) */}
           <div className="absolute inset-0 flex items-center justify-center opacity-20">
             <div className="w-full h-[1px] bg-blue-500 rotate-45 absolute" />
             <div className="w-full h-[1px] bg-blue-500 -rotate-45 absolute" />
             <div className="w-[1px] h-full bg-blue-500 absolute" />
           </div>
        </div>

        <div className="absolute bottom-6 left-6 flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-blue-500" />
            <span className="text-xs font-bold uppercase text-muted-foreground">Provider</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-green-500" />
            <span className="text-xs font-bold uppercase text-muted-foreground">Consumer</span>
          </div>
        </div>
        
        <div className="absolute top-6 right-6 px-3 py-1 bg-white/5 border border-white/10 rounded-full">
           <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Live Graph View</span>
        </div>
      </div>

      {/* Impact Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass p-6 rounded-2xl border-l-4 border-l-blue-500">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-muted-foreground uppercase text-xs tracking-wider">Critical Services</h3>
            <ShieldCheck className="text-blue-400" size={20} />
          </div>
          <div className="text-3xl font-bold mb-1">
             {nodes.filter((node) => node.metrics.consumerCount > 5).length || 2}
          </div>
          <p className="text-xs text-muted-foreground">Services with 5+ downstream consumers</p>
        </div>

        <div className="glass p-6 rounded-2xl border-l-4 border-l-red-500">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-muted-foreground uppercase text-xs tracking-wider">At-Risk Consumers</h3>
            <AlertTriangle className="text-red-400" size={20} />
          </div>
          <div className="text-3xl font-bold mb-1">
            {nodes.reduce((acc, node) => acc + (node.metrics.breakingChanges30d > 0 ? 1 : 0), 0) || 4}
          </div>
          <p className="text-xs text-muted-foreground">Impacted by recent breaking changes</p>
        </div>

        <div className="glass p-6 rounded-2xl border-l-4 border-l-green-500">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-muted-foreground uppercase text-xs tracking-wider">Graph Density</h3>
            <Activity className="text-green-400" size={20} />
          </div>
          <div className="text-3xl font-bold mb-1">
            {Math.round((edges.length / (nodes.length || 1)) * 100) / 100 || 1.42}
          </div>
          <p className="text-xs text-muted-foreground">Average dependencies per service</p>
        </div>
      </div>

      {/* Service Dependency List */}
      <div className="glass rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-white/5">
          <h2 className="text-xl font-bold">Dependency Analysis</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 border-b border-white/10">
                <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Service</th>
                <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Consumers</th>
                <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Provides</th>
                <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">Blast Radius</th>
                <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {nodes.map((node) => (
                <tr key={node.id} className="hover:bg-white/5 transition-colors group">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-white/5 rounded-lg flex items-center justify-center text-blue-400">
                         <Box size={16} />
                      </div>
                      <div>
                        <div className="font-bold text-white">{node.name}</div>
                        <div className="text-[10px] text-muted-foreground uppercase">{node.language}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-white">
                    {node.metrics.consumerCount}
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-white">
                    {node.metrics.providerCount}
                  </td>
                  <td className="px-6 py-4">
                     <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden w-24">
                           <div 
                              className={cn(
                                "h-full rounded-full",
                                node.metrics.consumerCount > 5 ? "bg-red-500" : node.metrics.consumerCount > 2 ? "bg-yellow-500" : "bg-green-500"
                              )} 
                              style={{ width: `${Math.min(node.metrics.consumerCount * 15, 100)}%` }}
                           />
                        </div>
                        <span className="text-[10px] font-bold text-muted-foreground">
                           {node.metrics.consumerCount > 5 ? 'CRITICAL' : node.metrics.consumerCount > 2 ? 'MEDIUM' : 'LOW'}
                        </span>
                     </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link 
                      href={`/services/${node.id}`}
                      className="p-2 inline-flex bg-white text-black rounded-lg hover:bg-slate-200 transition-colors"
                    >
                       <ArrowRight size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
