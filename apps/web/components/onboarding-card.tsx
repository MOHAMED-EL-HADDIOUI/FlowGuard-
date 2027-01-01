'use client';

import { Shield, CheckCircle2, Circle, Terminal } from 'lucide-react';
import { CopyButton } from './copy-button';

interface OnboardingStep {
  id: string;
  label: string;
  completed: boolean;
}

interface OnboardingData {
  status: string;
  steps: OnboardingStep[];
  quickStart: Record<string, string>;
}

export function OnboardingCard({ data }: { data: OnboardingData }) {
  return (
    <div className="glass rounded-2xl overflow-hidden border-blue-500/20 shadow-2xl shadow-blue-500/5">
      <div className="bg-blue-500/10 p-6 border-b border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center text-black">
            <Shield size={24} />
          </div>
          <div>
            <h2 className="text-xl font-bold">Getting Started</h2>
            <p className="text-sm text-blue-300 opacity-80">Follow these steps to enable API protection.</p>
          </div>
        </div>
        <div className="hidden md:block">
          <span className="text-xs font-bold uppercase tracking-widest bg-blue-500/20 text-blue-400 px-3 py-1 rounded-full">
            SDK Integration Pending
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-0">
        {/* Steps List */}
        <div className="p-6 space-y-6 border-b lg:border-b-0 lg:border-r border-white/5">
          <h3 className="text-sm font-bold uppercase text-muted-foreground tracking-wider mb-4">Implementation Steps</h3>
          <div className="space-y-4">
            {data.steps.map((step) => (
              <div key={step.id} className="flex items-start gap-4 group">
                <div className="mt-1">
                  {step.completed ? (
                    <CheckCircle2 className="text-green-500" size={20} />
                  ) : (
                    <Circle className="text-muted-foreground group-hover:text-blue-400 transition-colors" size={20} />
                  )}
                </div>
                <div className="flex-1">
                  <p className={step.completed ? "text-muted-foreground line-through" : "text-foreground font-medium"}>
                    {step.label}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 p-4 bg-white/5 rounded-xl border border-white/5">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Once you&apos;ve integrated the SDK, FlowGuard will automatically discover your API endpoints and begin monitoring for breaking changes.
            </p>
          </div>
        </div>

        {/* Quick Start Commands */}
        <div className="p-6 bg-black/20">
          <h3 className="text-sm font-bold uppercase text-muted-foreground tracking-wider mb-6 flex items-center gap-2">
            <Terminal size={16} />
            Quick Start Commands
          </h3>
          
          <div className="space-y-6">
            {Object.entries(data.quickStart).map(([lang, command]) => (
              <div key={lang} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-muted-foreground uppercase">{lang}</span>
                </div>
                <div className="flex items-center gap-2 bg-black/40 p-3 rounded-lg border border-white/5 group relative">
                  <code className="text-sm text-blue-300 font-mono flex-1 overflow-x-auto whitespace-nowrap scrollbar-hide">
                    {command}
                  </code>
                  <CopyButton text={command} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-col gap-3">
            <a 
              href="https://docs.flowguard.dev/sdk" 
              target="_blank"
              className="w-full text-center bg-white text-black py-2.5 rounded-lg font-bold hover:bg-slate-200 transition-all text-sm"
            >
              Read SDK Documentation
            </a>
            <p className="text-[10px] text-center text-muted-foreground uppercase tracking-tighter">
              Supports Node.js, Python, Go, and Java.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
