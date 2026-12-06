'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, RefreshCw, Shield, Users } from 'lucide-react';

interface SecurityData {
  auth: { mode: string; accountCount: number };
  vault: {
    backend: string;
    algorithm: string;
    keyVersion: number;
    providerSecretsStored: number;
    mcpSecretsStored: number;
  };
  users: Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    lastLoginAt: string | null;
    createdAt: string;
  }>;
  auditEvents: Array<{
    id: string;
    actorType: string;
    actorId: string | null;
    eventType: string;
    entityType: string;
    entityId: string;
    details: string;
    createdAt: string;
  }>;
  permissionAudits: Array<{
    id: string;
    runId: string;
    agentId: string;
    tool: string;
    decision: string;
    reason: string;
    createdAt: string;
  }>;
}

export function SecurityPanel() {
  const [data, setData] = useState<SecurityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/enterprise/security');
      if (!res.ok) return;
      setData((await res.json()) as SecurityData);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRotateKey = async () => {
    setRotating(true);
    setMessage(null);
    try {
      const res = await fetch('/api/enterprise/security', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rotate_vault_key' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMessage(json.error || 'Key rotation failed.');
        return;
      }
      setMessage(
        `Rotated Credential Vault master key to v${json.newKeyVersion} (${json.rotatedSecrets} provider secrets, ${json.rotatedMcpSecrets} MCP credentials re-encrypted).`
      );
      await load();
    } finally {
      setRotating(false);
    }
  };

  if (loading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading Security & Credential Vault posture…</span>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
        Sign in as workspace owner to view Credential Vault and Audit dashboards.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Credential Vault Posture */}
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-500" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Credential Vault</h3>
              <p className="text-xs text-slate-500">
                {data.vault.backend} · {data.vault.algorithm}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={rotating}
            onClick={handleRotateKey}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
            <span>Rotate Vault Key</span>
          </button>
        </div>

        {message && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500">Encryption Key Version</div>
            <div className="mt-1 font-mono tabular-nums font-semibold">v{data.vault.keyVersion}</div>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500">Provider Secrets</div>
            <div className="mt-1 font-mono tabular-nums font-semibold">{data.vault.providerSecretsStored}</div>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500">MCP Credentials</div>
            <div className="mt-1 font-mono tabular-nums font-semibold">{data.vault.mcpSecretsStored}</div>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500">Auth Mode</div>
            <div className="mt-1 font-medium capitalize">
              {data.auth.mode} · {data.auth.accountCount} accounts
            </div>
          </div>
        </div>
      </section>

      {/* RBAC & Permission Matrix */}
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-indigo-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Role-Based Access & Permission Matrix</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-4">Capability</th>
                <th className="py-2 pr-4">Owner</th>
                <th className="py-2 pr-4">Editor</th>
                <th className="py-2">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              <tr>
                <td className="py-2 pr-4 font-medium">Credential Vault & Key Rotation</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 pr-4 text-slate-400">Deny</td>
                <td className="py-2 text-slate-400">Deny</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium">Providers, Models & MCP Config</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 text-slate-500">Read-only</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium">Agent Execution & Tool Approval</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 text-slate-400">Deny</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium">Knowledge Ingestion & Search</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 pr-4 text-emerald-600 dark:text-emerald-400">Allow</td>
                <td className="py-2 text-emerald-600 dark:text-emerald-400">Search only</td>
              </tr>
            </tbody>
          </table>
        </div>

        {data.users.length === 0 ? (
          <p className="text-xs text-slate-500">
            Single-operator local mode active. Owner, Editor, and Viewer policies enforce fail-closed boundaries once accounts are provisioned.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 text-right">Last Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-4 font-medium">{u.name}</td>
                    <td className="py-2 pr-4 font-mono text-slate-500">{u.email}</td>
                    <td className="py-2 pr-4 capitalize">{u.role}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Immutable Audit Log */}
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-indigo-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Vault, Settings & Permission Audit Trail
          </h3>
        </div>
        {data.auditEvents.length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Event</th>
                  <th className="py-2 pr-4">Target</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {data.auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2 pr-4 font-mono text-slate-800 dark:text-slate-200">{ev.eventType}</td>
                    <td className="py-2 pr-4 text-slate-600 dark:text-slate-400">
                      {ev.entityType} · {ev.entityId}
                    </td>
                    <td className="py-2 pr-4 text-slate-500 capitalize">{ev.actorType}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
