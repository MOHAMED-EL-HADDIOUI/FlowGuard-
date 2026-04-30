'use client';

import { useState } from 'react';
import { useOrganization, OrganizationSwitcher, UserButton } from '@clerk/nextjs';
import { Shield, Key, Bell, Users, CreditCard, Trash2, Plus, Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/utils';
import { CopyButton } from '../../components/copy-button';

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<'team' | 'api-keys' | 'notifications' | 'billing'>('team');
  const { organization } = useOrganization();

  const tabs = [
    { id: 'team', label: 'Team Members', icon: Users },
    { id: 'api-keys', label: 'API Keys', icon: Key },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'billing', label: 'Billing', icon: CreditCard },
  ] as const;

  // Mock data - would come from API in production
  const teamMembers = [
    { id: '1', name: 'Admin User', email: 'admin@acme.com', role: 'owner', avatar: 'A' },
    { id: '2', name: 'John Doe', email: 'john@acme.com', role: 'admin', avatar: 'J' },
    { id: '3', name: 'Jane Smith', email: 'jane@acme.com', role: 'member', avatar: 'J' },
  ];

  const apiKeys = [
    { id: '1', name: 'Production Key', prefix: 'fg_live_abc123', created: '2025-01-15', lastUsed: '2 hours ago' },
    { id: '2', name: 'Development Key', prefix: 'fg_test_xyz789', created: '2025-02-01', lastUsed: '10 minutes ago' },
  ];

  const roles = ['owner', 'admin', 'member', 'readonly'];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight gradient-text">Settings</h1>
        <p className="text-muted-foreground mt-2">
          Manage your organization settings, team, and API keys.
        </p>
      </div>

      {/* Organization Switcher */}
      <div className="glass rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Current Organization</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Switch between organizations or manage the current one.
            </p>
          </div>
          <OrganizationSwitcher
            appearance={{
              elements: {
                organizationSwitcherTrigger: "bg-white/10 hover:bg-white/20 px-4 py-2 rounded-lg transition-colors"
              }
            }}
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="glass rounded-2xl overflow-hidden">
        <div className="border-b border-white/10">
          <nav className="flex">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex items-center gap-2 px-6 py-4 text-sm font-medium transition-colors border-b-2',
                    activeTab === tab.id
                      ? 'border-white text-white'
                      : 'border-transparent text-muted-foreground hover:text-white hover:border-white/20'
                  )}
                >
                  <Icon size={18} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-6">
          {/* Team Members Tab */}
          {activeTab === 'team' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold">Team Members</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Manage who has access to your organization.
                  </p>
                </div>
                <button className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors">
                  <Plus size={16} />
                  Invite Member
                </button>
              </div>

              <div className="space-y-3">
                {teamMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold">
                        {member.avatar}
                      </div>
                      <div>
                        <div className="font-medium">{member.name}</div>
                        <div className="text-sm text-muted-foreground">{member.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <select
                        defaultValue={member.role}
                        className="bg-white/10 border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                      >
                        {roles.map((role) => (
                          <option key={role} value={role}>
                            {role.charAt(0).toUpperCase() + role.slice(1)}
                          </option>
                        ))}
                      </select>
                      {member.role !== 'owner' && (
                        <button className="p-2 text-muted-foreground hover:text-red-400 transition-colors">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* API Keys Tab */}
          {activeTab === 'api-keys' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold">API Keys</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Create and manage API keys for SDK and CI/CD integration.
                  </p>
                </div>
                <button className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors">
                  <Plus size={16} />
                  Create Key
                </button>
              </div>

              <div className="space-y-3">
                {apiKeys.map((key) => (
                  <div
                    key={key.id}
                    className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center text-green-400">
                        <Key size={20} />
                      </div>
                      <div>
                        <div className="font-medium">{key.name}</div>
                        <div className="text-sm text-muted-foreground font-mono">{key.prefix}...</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-sm text-muted-foreground">
                        <div>Last used: {key.lastUsed}</div>
                        <div>Created: {key.created}</div>
                      </div>
                      <CopyButton text={`${key.prefix}...`} />
                      <button className="p-2 text-muted-foreground hover:text-red-400 transition-colors">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <Shield className="text-yellow-400 mt-0.5" size={20} />
                  <div>
                    <div className="font-medium text-yellow-400">Security Best Practices</div>
                    <ul className="text-sm text-muted-foreground mt-1 space-y-1">
                      <li>• Never commit API keys to version control</li>
                      <li>• Rotate keys every 90 days</li>
                      <li>• Use separate keys for development and production</li>
                      <li>• Revoke keys immediately if compromised</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Notifications Tab */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold">Notification Channels</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Configure where alerts are sent when breaking changes are detected.
                </p>
              </div>

              <div className="space-y-4">
                <NotificationChannel
                  name="Slack"
                  description="Send alerts to a Slack channel"
                  configured={true}
                />
                <NotificationChannel
                  name="Email"
                  description="Send alerts via email"
                  configured={true}
                />
                <NotificationChannel
                  name="PagerDuty"
                  description="Create incidents for critical alerts"
                  configured={false}
                />
                <NotificationChannel
                  name="Webhook"
                  description="Send alerts to a custom webhook URL"
                  configured={false}
                />
              </div>
            </div>
          )}

          {/* Billing Tab */}
          {activeTab === 'billing' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold">Current Plan</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Manage your subscription and usage.
                  </p>
                </div>
                <div className="bg-white text-black px-4 py-2 rounded-lg font-bold">
                  Pro Plan
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <UsageCard label="Services" used={8} limit={20} />
                <UsageCard label="Requests (this month)" used={243500} limit={1000000} />
                <UsageCard label="Data Retention" used={90} limit={90} unit="days" />
              </div>

              <div className="bg-white/5 border border-white/10 rounded-xl p-6">
                <h4 className="font-bold mb-4">Plan Features</h4>
                <ul className="space-y-2 text-sm">
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    Up to 20 services
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    1,000,000 requests per month
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    90-day data retention
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    Unlimited team members
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    All CI/CD integrations
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="text-green-400" size={16} />
                    Email support (48h response)
                  </li>
                </ul>
              </div>

              <div className="flex items-center gap-3">
                <button className="bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors">
                  Upgrade Plan
                </button>
                <button className="text-muted-foreground hover:text-white transition-colors">
                  Cancel Subscription
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Danger Zone */}
      <div className="glass rounded-2xl p-6 border border-red-500/20">
        <div className="flex items-center gap-3 mb-4">
          <Trash2 className="text-red-400" size={20} />
          <h3 className="text-lg font-bold text-red-400">Danger Zone</h3>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          Once you delete your organization, there is no going back. Please be certain.
        </p>
        <button className="bg-red-500/20 text-red-400 border border-red-500/30 px-4 py-2 rounded-lg font-bold hover:bg-red-500/30 transition-colors">
          Delete Organization
        </button>
      </div>
    </div>
  );
}

function NotificationChannel({
  name,
  description,
  configured,
}: {
  name: string;
  description: string;
  configured: boolean;
}) {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5">
      <div>
        <div className="font-medium">{name}</div>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
      <button
        className={cn(
          "px-4 py-2 rounded-lg text-sm font-bold transition-colors",
          configured
            ? "bg-white/10 hover:bg-white/20"
            : "bg-white text-black hover:bg-slate-200"
        )}
      >
        {configured ? 'Configure' : 'Connect'}
      </button>
    </div>
  );
}

function UsageCard({
  label,
  used,
  limit,
  unit,
}: {
  label: string;
  used: number;
  limit: number;
  unit?: string;
}) {
  const percentage = Math.min((used / limit) * 100, 100);
  
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-4">
      <div className="text-sm text-muted-foreground mb-2">{label}</div>
      <div className="text-2xl font-bold mb-2">
        {used.toLocaleString()}
        {unit && <span className="text-sm font-normal text-muted-foreground ml-1">{unit}</span>}
        <span className="text-sm font-normal text-muted-foreground"> / {limit.toLocaleString()}{unit && ` ${unit}`}</span>
      </div>
      <div className="h-2 bg-white/10 rounded-full overflow-hidden">
        <div
          className={cn(
            "h-full transition-all",
            percentage > 90 ? "bg-red-500" : percentage > 70 ? "bg-yellow-500" : "bg-green-500"
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
