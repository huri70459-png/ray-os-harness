'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Server,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';

export interface McpServerView {
  id: string;
  name: string;
  description: string;
  transport: 'stdio' | 'sse' | 'http';
  endpoint: string;
  args: string[];
  authType: 'none' | 'bearer' | 'header' | 'oauth';
  authMask: string;
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'error';
  lastTestedAt: string | null;
  lastError: string | null;
  tools: string[];
}

export function McpManagerPanel() {
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'sse' | 'http'>('stdio');
  const [endpoint, setEndpoint] = useState('');
  const [argsInput, setArgsInput] = useState('');
  const [authType, setAuthType] = useState<'none' | 'bearer' | 'header' | 'oauth'>('none');
  const [authToken, setAuthToken] = useState('');

  const loadServers = useCallback(async () => {
    try {
      const res = await fetch('/api/enterprise/mcp');
      if (!res.ok) return;
      const data = await res.json();
      setServers((data.servers ?? []) as McpServerView[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  const openAdd = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setTransport('stdio');
    setEndpoint('');
    setArgsInput('');
    setAuthType('none');
    setAuthToken('');
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (s: McpServerView) => {
    setEditingId(s.id);
    setName(s.name);
    setDescription(s.description);
    setTransport(s.transport);
    setEndpoint(s.endpoint);
    setArgsInput(s.args.join(' '));
    setAuthType(s.authType);
    setAuthToken('');
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusyId('form');
    try {
      const res = await fetch('/api/enterprise/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name,
          description,
          transport,
          endpoint,
          args: argsInput
            .split(/\s+/)
            .map((a) => a.trim())
            .filter(Boolean),
          authType,
          ...(authToken.trim() ? { authToken: authToken.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save MCP server.');
        return;
      }
      setFormOpen(false);
      await loadServers();
    } finally {
      setBusyId(null);
    }
  };

  const runAction = async (action: 'toggle' | 'test' | 'delete', id: string) => {
    setBusyId(id);
    try {
      await fetch('/api/enterprise/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, id }),
      });
      await loadServers();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Visual MCP Server Manager
          </h2>
          <p className="text-xs text-slate-500">
            Configure Model Context Protocol servers, transports, and encrypted credentials visually.
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Server</span>
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {editingId ? 'Edit MCP Server' : 'Add MCP Server'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Server Name
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., GitHub Enterprise MCP"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Transport
              </label>
              <select
                value={transport}
                onChange={(e) => setTransport(e.target.value as typeof transport)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              >
                <option value="stdio">Standard I/O (stdio)</option>
                <option value="sse">Server-Sent Events (SSE)</option>
                <option value="http">Streamable HTTP</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {transport === 'stdio' ? 'Command / Executable' : 'Endpoint URL'}
              </label>
              <input
                required
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder={transport === 'stdio' ? 'npx @modelcontextprotocol/server-github' : 'https://mcp.example.com/sse'}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Authentication
              </label>
              <select
                value={authType}
                onChange={(e) => setAuthType(e.target.value as typeof authType)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              >
                <option value="none">None</option>
                <option value="bearer">Bearer Token (Encrypted in Vault)</option>
                <option value="header">Custom Auth Header (Encrypted in Vault)</option>
                <option value="oauth">OAuth 2.1</option>
              </select>
            </div>

            {transport === 'stdio' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Arguments (space-separated)
                </label>
                <input
                  value={argsInput}
                  onChange={(e) => setArgsInput(e.target.value)}
                  placeholder="--read-only --port 0"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            )}

            {authType !== 'none' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Credential / Token
                </label>
                <input
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Sealed in AES-256-GCM Vault"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            )}

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Description
              </label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tools and resources exposed by this MCP server"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'form'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-500"
            >
              {busyId === 'form' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingId ? 'Save Changes' : 'Add Server'}</span>
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading MCP servers…</span>
        </div>
      ) : (
        <div className="space-y-3">
          {servers.map((s) => {
            const busy = busyId === s.id;
            return (
              <div
                key={s.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <Server className="w-4 h-4 text-indigo-500 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">{s.name}</h3>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-mono text-slate-500 uppercase">{s.transport}</span>
                    <span className="text-xs text-slate-400">·</span>
                    {s.status === 'connected' && s.enabled ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Connected</span>
                      </span>
                    ) : s.status === 'error' ? (
                      <span className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Error</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <WifiOff className="w-3.5 h-3.5" />
                        <span>Disabled</span>
                      </span>
                    )}
                  </div>
                  {s.description && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{s.description}</p>
                  )}
                  <div className="mt-1.5 text-xs font-mono text-slate-500 truncate">
                    {s.endpoint} {s.args.join(' ')} · Auth: {s.authType}
                    {s.authMask ? ` (${s.authMask})` : ''}
                  </div>
                  {s.lastError && <div className="mt-1 text-xs text-red-500">{s.lastError}</div>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction('test', s.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(s)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    title="Edit server"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction('toggle', s.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                      s.enabled
                        ? 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        : 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500'
                    }`}
                  >
                    {s.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction('delete', s.id)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-400 hover:text-red-500 hover:border-red-300 dark:hover:border-red-900"
                    title="Delete server"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
