import { ClerkProvider, UserButton, OrganizationSwitcher, SignedIn, SignedOut, SignInButton } from "@clerk/nextjs";
import { dark } from "@clerk/themes";
import Link from 'next/link';
import { Shield, Settings, Bell, Menu, AlertTriangle, BarChart3, LayoutDashboard, Activity } from 'lucide-react';
import { ProductTour } from '../components/product-tour';
import { MobileNav } from '../components/mobile-nav';
import { ClientNavLink } from '../components/client-nav-link';
import "./globals.css";

export const metadata = {
  title: 'FlowGuard - API Contract Testing',
  description: 'Automated API contract testing that intercepts traffic, infers schemas, detects breaking changes, and alerts teams before they break consumers.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider appearance={{ baseTheme: dark }}>
      <html lang="en">
        <body className="min-h-screen flex flex-col">
          {/* Skip to main content link for keyboard accessibility */}
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>

          <nav className="border-b border-border bg-background/50 backdrop-blur-md sticky top-0 z-50" role="navigation" aria-label="Main navigation">
            <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
              <div className="flex items-center gap-8">
                <Link href="/" className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-white rounded-lg flex items-center justify-center">
                    <Shield className="text-black w-5 h-5" aria-hidden="true" />
                  </div>
                  <span className="font-bold text-xl tracking-tight">FlowGuard</span>
                </Link>

                <div className="hidden md:flex items-center gap-1">
                  <ClientNavLink href="/dashboard" icon={<LayoutDashboard size={16} aria-hidden="true" />}>
                    Overview
                  </ClientNavLink>
                  <ClientNavLink href="/services" icon={<Activity size={16} aria-hidden="true" />}>
                    Services
                  </ClientNavLink>
                  <ClientNavLink href="/alerts" icon={<AlertTriangle size={16} aria-hidden="true" />}>
                    Alerts
                  </ClientNavLink>
                  <ClientNavLink href="/impact" icon={<BarChart3 size={16} aria-hidden="true" />}>
                    Impact
                  </ClientNavLink>
                  <ClientNavLink href="/settings" icon={<Settings size={16} aria-hidden="true" />}>
                    Settings
                  </ClientNavLink>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <button
                  className="p-2 text-muted-foreground hover:text-foreground relative"
                  aria-label="View notifications"
                  title="Notifications"
                >
                  <Bell size={20} aria-hidden="true" />
                  <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full border-2 border-background" aria-label="You have unread notifications" />
                </button>
                <div className="h-6 w-[1px] bg-border mx-2" aria-hidden="true" />
                <OrganizationSwitcher
                  appearance={{
                    elements: {
                      organizationSwitcherTrigger: "text-foreground hover:bg-accent/50 p-2 rounded-md transition-colors"
                    }
                  }}
                  aria-label="Switch organization"
                />
                <SignedIn>
                  <UserButton afterSignOutUrl="/" />
                </SignedIn>
                <SignedOut>
                  <SignInButton mode="modal">
                    <button className="bg-white text-black px-4 py-2 rounded-md text-sm font-bold hover:bg-slate-200 transition-colors">
                      Sign In
                    </button>
                  </SignInButton>
                </SignedOut>
                <MobileNav />
              </div>
            </div>
          </nav>

          <main id="main-content" className="flex-1 max-w-7xl mx-auto w-full px-4 py-8" role="main">
            {children}
          </main>

          <ProductTour />

          <footer className="border-t border-border py-8 mt-16 bg-card/30" role="contentinfo">
            <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row justify-between items-center gap-4">
              <div className="flex items-center gap-2 opacity-50">
                <Shield size={16} aria-hidden="true" />
                <span className="text-sm font-medium">FlowGuard &copy; 2026. Data-driven protection.</span>
              </div>
              <nav className="flex gap-6 text-sm text-muted-foreground" aria-label="Footer navigation">
                <DisabledLink label="Docs" />
                <DisabledLink label="Privacy" />
                <DisabledLink label="Terms" />
                <DisabledLink label="Support" />
              </nav>
            </div>
          </footer>
        </body>
      </html>
    </ClerkProvider>
  );
}

function DisabledLink({ label }: { label: string }) {
  return (
    <span
      role="link"
      aria-disabled="true"
      tabIndex={-1}
      className="text-muted-foreground cursor-not-allowed"
    >
      {label}
    </span>
  );
}
