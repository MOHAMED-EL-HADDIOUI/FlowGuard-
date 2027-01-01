'use client';

import { useState } from 'react';
import useSWR, { mutate } from 'swr';
import { useOrganization } from '@clerk/nextjs';
import { Key, Plus, Trash2, Copy, Check, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import fetcher, { API_URL } from '../../../lib/fetcher';
import { formatTimeAgo } from '../../../lib/utils';

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  isActive: boolean;
  key?: string; // Only present on creation
}

export default function ApiKeysPage() {
  const { organization } = useOrganization();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newKeyData, setNewKeyData] = useState<ApiKey | null>(null);

  const { data, error, isLoading } = useSWR(
    organization ? `${API_URL}/v1/api-keys` : null,
    fetcher
  );

  if (!organization) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="glass p-8 rounded-2xl text-center max-w-md">
          <h2 className="text-xl font-bold mb-2">No Organization Selected</h2>
          <p className="text-muted-foreground">Please select an organization to manage API keys.</p>
        </div>
      </div>
    );
  }

  const apiKeys: ApiKey[] = data?.apiKeys || [];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight gradient-text">API Keys</h1>
          <p className="text-muted-foreground mt-2">
            Manage API keys for authenticating with the FlowGuard API.
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-slate-200 transition-colors shadow-lg shadow-white/5"
          aria-label="Create new API key"
        >
          <Plus size={16} aria-hidden="true" />
          Create API Key
        </button>
      </div>

      {/* New Key Alert */}
      {newKeyData && (
        <NewKeyAlert apiKey={newKeyData} onClose={() => setNewKeyData(null)} />
      )}

      {/* API Keys List */}
      <div className="glass rounded-2xl p-6">
        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 bg-white/5 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-12">
            <AlertTriangle className="mx-auto h-12 w-12 text-red-400 mb-4" />
            <p className="text-muted-foreground">Failed to load API keys</p>
          </div>
        ) : apiKeys.length === 0 ? (
          <div className="text-center py-12">
            <Key className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-bold mb-2">No API Keys</h3>
            <p className="text-muted-foreground mb-4">
              Create your first API key to start using the FlowGuard API.
            </p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="bg-white text-black px-4 py-2 rounded-lg text-sm font-bold hover:bg-slate-200 transition-colors"
            >
              Create API Key
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {apiKeys.map((apiKey) => (
              <ApiKeyCard key={apiKey.id} apiKey={apiKey} />
            ))}
          </div>
        )}
      </div>

      {/* Create Modal */}
      {showCreateModal && (
        <CreateApiKeyModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={(key) => {
            setNewKeyData(key);
            setShowCreateModal(false);
            mutate(`${API_URL}/v1/api-keys`);
          }}
        />
      )}
    </div>
  );
}

function ApiKeyCard({ apiKey }: { apiKey: ApiKey }) {
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleRevoke = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(`${API_URL}/v1/api-keys/${apiKey.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) throw new Error('Failed to revoke API key');

      mutate(`${API_URL}/v1/api-keys`);
      setShowConfirmDelete(false);
    } catch (error) {
      console.error('Failed to revoke API key:', error);
      alert('Failed to revoke API key. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="p-4 rounded-xl bg-white/5 border border-white/5">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <h3 className="font-bold text-lg">{apiKey.name}</h3>
            {apiKey.isActive ? (
              <span className="text-xs px-2 py-1 rounded-full bg-green-500/10 text-green-400 font-medium">
                Active
              </span>
            ) : (
              <span className="text-xs px-2 py-1 rounded-full bg-red-500/10 text-red-400 font-medium">
                Revoked
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <code className="px-2 py-1 bg-black/30 rounded font-mono">{apiKey.prefix}...</code>
          </div>
          <div className="flex flex-wrap gap-2 mb-2">
            {apiKey.scopes.map((scope) => (
              <span
                key={scope}
                className="text-xs px-2 py-1 rounded bg-blue-500/10 text-blue-400 font-medium"
              >
                {scope}
              </span>
            ))}
          </div>
          <div className="text-xs text-muted-foreground">
            Created {formatTimeAgo(apiKey.createdAt)}
            {apiKey.lastUsedAt && ` • Last used ${formatTimeAgo(apiKey.lastUsedAt)}`}
          </div>
        </div>

        {apiKey.isActive && (
          <div className="flex items-center gap-2">
            {!showConfirmDelete ? (
              <button
                onClick={() => setShowConfirmDelete(true)}
                className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                aria-label="Revoke API key"
                title="Revoke API key"
              >
                <Trash2 size={16} />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Confirm?</span>
                <button
                  onClick={handleRevoke}
                  disabled={isDeleting}
                  className="px-3 py-1 bg-red-500 text-white rounded text-sm font-medium hover:bg-red-600 disabled:opacity-50"
                >
                  {isDeleting ? 'Revoking...' : 'Yes'}
                </button>
                <button
                  onClick={() => setShowConfirmDelete(false)}
                  className="px-3 py-1 bg-white/10 rounded text-sm font-medium hover:bg-white/20"
                >
                  No
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CreateApiKeyModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (key: ApiKey) => void;
}) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['ingest']);
  const [isCreating, setIsCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);

    try {
      const response = await fetch(`${API_URL}/v1/api-keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name, scopes }),
      });

      if (!response.ok) throw new Error('Failed to create API key');

      const data = await response.json();
      onSuccess(data.apiKey);
    } catch (error) {
      console.error('Failed to create API key:', error);
      alert('Failed to create API key. Please try again.');
    } finally {
      setIsCreating(false);
    }
  };

  const toggleScope = (scope: string) => {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 max-w-md w-full">
        <h2 className="text-2xl font-bold mb-4">Create API Key</h2>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="key-name" className="block text-sm font-medium mb-2">
              Key Name
            </label>
            <input
              id="key-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Production API Key"
              required
              className="w-full px-3 py-2 bg-white/5 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-white/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">Scopes</label>
            <div className="space-y-2">
              {['ingest', 'read', 'admin'].map((scope) => (
                <label key={scope} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                    className="w-4 h-4"
                  />
                  <span className="text-sm">{scope}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="submit"
              disabled={isCreating || !name || scopes.length === 0}
              className="flex-1 bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isCreating ? 'Creating...' : 'Create Key'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white/10 rounded-lg font-medium hover:bg-white/20 transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function NewKeyAlert({ apiKey, onClose }: { apiKey: ApiKey; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [showKey, setShowKey] = useState(true);

  const handleCopy = () => {
    if (apiKey.key) {
      navigator.clipboard.writeText(apiKey.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="glass rounded-2xl p-6 border-2 border-green-500/20">
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 bg-green-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
          <Key className="text-green-400" size={20} />
        </div>
        <div className="flex-1">
          <h3 className="text-lg font-bold mb-2">API Key Created Successfully</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Save this key securely. For security reasons, it won&apos;t be shown again.
          </p>
          <div className="flex items-center gap-2 mb-4">
            <code className="flex-1 px-3 py-2 bg-black/30 rounded font-mono text-sm overflow-x-auto">
              {showKey ? apiKey.key : '••••••••••••••••••••••••••••••••'}
            </code>
            <button
              onClick={() => setShowKey(!showKey)}
              className="p-2 hover:bg-white/10 rounded transition-colors"
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              title={showKey ? 'Hide API key' : 'Show API key'}
            >
              {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              onClick={handleCopy}
              className="p-2 hover:bg-white/10 rounded transition-colors"
              aria-label="Copy API key"
              title="Copy API key"
            >
              {copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />}
            </button>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            I&apos;ve saved my key
          </button>
        </div>
      </div>
    </div>
  );
}
