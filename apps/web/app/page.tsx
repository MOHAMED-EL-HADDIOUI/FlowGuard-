'use client';

import Link from 'next/link';
import { Shield, Activity, Zap, CheckCircle, ArrowRight, Github, type LucideIcon } from 'lucide-react';

export default function HomePage() {
  return (
    <div className="space-y-24">
      {/* Hero Section */}
      <section className="relative">
        <div className="absolute inset-0 bg-gradient-to-b from-blue-500/10 to-transparent -z-10" />
        <div className="text-center space-y-8 py-24">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 text-sm text-muted-foreground">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
            </span>
            FlowGuard v1.0 is now available
          </div>

          <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-tight">
            <span className="block gradient-text">API Contract Testing</span>
            <span className="block gradient-text" style={{ background: 'linear-gradient(135deg, #60a5fa 0%, #3b82f6 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              That Just Works
            </span>
          </h1>

          <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
            FlowGuard automatically detects breaking changes in your API contracts before they reach production.
            Stop breaking your consumers&apos; integrations.
          </p>

          <div className="flex items-center justify-center gap-4">
            <Link
              href="/dashboard"
              className="bg-white text-black px-8 py-3 rounded-lg font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors shadow-lg shadow-white/10"
            >
              Open Dashboard
              <ArrowRight size={18} />
            </Link>
            <a
              href="https://github.com/flowguard/flowguard"
              target="_blank"
              rel="noopener noreferrer"
              className="px-8 py-3 rounded-lg font-bold border border-white/10 hover:bg-white/5 transition-colors flex items-center gap-2"
            >
              <Github size={18} />
              Star on GitHub
            </a>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <FeatureCard
          icon={Activity}
          title="Real-time Monitoring"
          description="Automatically intercept API traffic and infer schemas from real requests and responses."
        />
        <FeatureCard
          icon={Shield}
          title="Breaking Change Detection"
          description="Catch breaking changes before they reach production. Get alerts before consumers break."
        />
        <FeatureCard
          icon={Zap}
          title="Zero-config Setup"
          description="Drop in our SDK and get immediate visibility into your API contract health."
        />
      </section>

      {/* Stats Section */}
      <section className="glass rounded-2xl p-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 text-center">
          <div>
            <div className="text-4xl font-bold gradient-text">10M+</div>
            <div className="text-sm text-muted-foreground mt-1">API calls monitored daily</div>
          </div>
          <div>
            <div className="text-4xl font-bold gradient-text">500+</div>
            <div className="text-sm text-muted-foreground mt-1">Breaking changes prevented</div>
          </div>
          <div>
            <div className="text-4xl font-bold gradient-text">99.9%</div>
            <div className="text-sm text-muted-foreground mt-1">Uptime SLA</div>
          </div>
          <div>
            <div className="text-4xl font-bold gradient-text">100%</div>
            <div className="text-sm text-muted-foreground mt-1">TypeScript coverage</div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="text-center space-y-6">
        <h2 className="text-3xl font-bold">Ready to prevent breaking changes?</h2>
        <p className="text-muted-foreground max-w-xl mx-auto">
          Start monitoring your API contracts today with our free tier. No credit card required.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 bg-white text-black px-8 py-3 rounded-lg font-bold hover:bg-slate-200 transition-colors shadow-lg shadow-white/10"
        >
          Get Started Free
          <CheckCircle size={18} />
        </Link>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 pt-8 text-center text-sm text-muted-foreground">
        <div className="flex items-center justify-center gap-4 mb-4">
          <Shield size={16} />
          <span>FlowGuard © 2026. All rights reserved.</span>
        </div>
        <div className="flex items-center justify-center gap-6">
          <span className="hover:text-foreground cursor-not-allowed" role="link" aria-disabled="true">Documentation</span>
          <span className="hover:text-foreground cursor-not-allowed" role="link" aria-disabled="true">Privacy</span>
          <span className="hover:text-foreground cursor-not-allowed" role="link" aria-disabled="true">Terms</span>
          <span className="hover:text-foreground cursor-not-allowed" role="link" aria-disabled="true">Twitter</span>
        </div>
      </footer>
    </div>
  );
}

function FeatureCard({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return (
    <div className="glass p-6 rounded-2xl space-y-4 hover:bg-white/5 transition-colors">
      <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400">
        <Icon size={24} />
      </div>
      <h3 className="text-xl font-bold">{title}</h3>
      <p className="text-muted-foreground">{description}</p>
    </div>
  );
}
