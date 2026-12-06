'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Server,
  WifiOff,
} from 'lucide-react';

export interface ProviderCardData {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: 'cloud' | 'local' | 'gateway';
  baseUrl: string;
  defaultModel: string;
  temperature: number;
  maxTokens: number;
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'error' | 'unconfigured';
  requiresApiKey: boolean;
  hasSecret: boolean;
  maskedSecret: string;
  keyVersion: number | null;
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  modelCount: number;
  models: Array<{ id: string; modelId: string; displayName: string }>;
}

interface ProviderDraft {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  temperature: number;
  maxTokens: number;
  enabled: boolean;
}

export function ProvidersPanel({ onModelsSynced }: { onModelsSynced?: () => void }) {
  const [providers, setProviders] = useState<ProviderCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedSlug, setExpandedSlug] = useState<string | null>('openai');
  const [drafts, setDrafts] = useState<Record<string, ProviderDraft>>({});
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});

  const loadProviders = useCallback(async () => {
    try {
      const res = await fetch('/api/enterprise/providers');
      if (!res.ok) return;
      const data = await res.json();
      const list = (data.providers ?? []) as ProviderCardData[];
      setProviders(list);
      setDrafts((prev) => {
        const next: Record<string, ProviderDraft> = { ...prev };
        for (const p of list) {
          if (!next[p.slug]) {
            next[p.slug] = {
              baseUrl: p.baseUrl,
              apiKey: '',
              defaultModel: p.defaultModel,
              temperature: p.temperature,
              maxTokens: p.maxTokens,
              enabled: p.enabled,
            };
          }
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const updateDraft = (slug: string, patch: Partial<ProviderDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [slug]: { ...prev[slug], ...patch },
    }));
  };

  const handleSave = async (p: ProviderCardData) => {
    const draft = drafts[p.slug];
    if (!draft) return;
    setBusySlug(p.slug);
    try {
      const res = await fetch('/api/enterprise/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          slug: p.slug,
          baseUrl: draft.baseUrl,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          defaultModel: draft.defaultModel,
          temperature: Number(draft.temperature),
          maxTokens: Number(draft.maxTokens),
          enabled: draft.enabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback((f) => ({ ...f, [p.slug]: { ok: false, text: data.error || 'Save failed' } }));
        return;
      }
      updateDraft(p.slug, { apiKey: '' });
      setFeedback((f) => ({
        ...f,
        [p.slug]: {
          ok: true,
          text: data.health?.ok
            ? `Saved & connected (${data.health.latencyMs}ms)`
            : `Saved to Credential Vault (${data.health?.error || data.health?.status || 'ready'})`,
        },
      }));
      await loadProviders();
    } finally {
      setBusySlug(null);
    }
  };

  const handleTest = async (slug: string) => {
    setBusySlug(slug);
    try {
      const res = await fetch('/api/enterprise/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'test', slug }),
      });
      const data = await res.json();
      setFeedback((f) => ({
        ...f,
        [slug]: {
          ok: Boolean(data.health?.ok),
          text: data.health?.ok
            ? `Connection healthy (${data.health.latencyMs}ms)`
            : data.health?.error || 'Connection check failed',
        },
      }));
      await loadProviders();
    } finally {
      setBusySlug(null);
    }
  };

  const handleSyncModels = async (slug: string) => {
    setBusySlug(slug);
    try {
      const res = await fetch('/api/enterprise/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'sync_models', slug }),
      });
      const data = await res.json();
      setFeedback((f) => ({
        ...f,
        [slug]: {
          ok: res.ok,
          text: res.ok ? `Synced ${data.syncedCount} models into Model Registry` : data.error || 'Sync failed',
        },
      }));
      await loadProviders();
      onModelsSynced?.();
    } finally {
      setBusySlug(null);
    }
  };

  const renderStatus = (p: ProviderCardData) => {
    if (p.status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Connected</span>
          {p.lastLatencyMs !== null && (
            <span className="font-mono tabular-nums text-slate-400">· {p.lastLatencyMs}ms</span>
          )}
        </span>
      );
    }
    if (p.status === 'error') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Error</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
        <WifiOff className="w-3.5 h-3.5" />
        <span>{p.hasSecret || !p.requiresApiKey ? 'Standby' : 'Unconfigured'}</span>
      </span>
    );
  };

  if (loading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading AI Provider Registry…</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {providers.map((p) => {
        const expanded = expandedSlug === p.slug;
        const draft = drafts[p.slug];
        const msg = feedback[p.slug];
        const busy = busySlug === p.slug;

        return (
          <div
            key={p.slug}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden"
          >
            {/* Card Header */}
            <button
              type="button"
              onClick={() => setExpandedSlug(expanded ? null : p.slug)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                  {p.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-500 capitalize">{p.category}</span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-mono tabular-nums text-slate-500">{p.modelCount} models</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{p.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                {renderStatus(p)}
                {expanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </div>
            </button>

            {/* Expanded OpenCode-style Config View */}
            {expanded && draft && (
              <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      API Key {p.hasSecret ? `(Vault: ${p.maskedSecret} · v${p.keyVersion ?? 1})` : p.requiresApiKey ? '(Not stored)' : '(Optional for local)'}
                    </label>
                    <div className="relative">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="password"
                        value={draft.apiKey}
                        onChange={(e) => updateDraft(p.slug, { apiKey: e.target.value })}
                        placeholder={p.hasSecret ? 'Enter new key to rotate in Vault' : 'Paste API key (encrypted with AES-256-GCM)'}
                        className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Base URL
                    </label>
                    <div className="relative">
                      <Server className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        value={draft.baseUrl}
                        onChange={(e) => updateDraft(p.slug, { baseUrl: e.target.value })}
                        className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Default Model
                    </label>
                    <select
                      value={draft.defaultModel}
                      onChange={(e) => updateDraft(p.slug, { defaultModel: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      {p.models.map((m) => (
                        <option key={m.id} value={m.modelId}>
                          {m.displayName} ({m.modelId})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Temperature
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="2"
                        value={draft.temperature}
                        onChange={(e) => updateDraft(p.slug, { temperature: Number(e.target.value) })}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Max Tokens
                      </label>
                      <input
                        type="number"
                        step="512"
                        min="128"
                        value={draft.maxTokens}
                        onChange={(e) => updateDraft(p.slug, { maxTokens: Number(e.target.value) })}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>

                {msg && (
                  <div
                    className={`text-xs px-3 py-2 rounded-lg border ${
                      msg.ok
                        ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {msg.text}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) => updateDraft(p.slug, { enabled: e.target.checked })}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>Enable provider in AI Router</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSyncModels(p.slug)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                      <span>Sync Models</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTest(p.slug)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <span>Test Connection</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSave(p)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
