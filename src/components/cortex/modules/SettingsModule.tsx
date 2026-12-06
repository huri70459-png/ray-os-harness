'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Moon,
  RotateCcw,
  Search,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { CortexState, RouterSettings } from '@/lib/types';
import { ProvidersPanel } from './settings/ProvidersPanel';
import { ModelsPanel } from './settings/ModelsPanel';
import { McpManagerPanel } from './settings/McpManagerPanel';
import { SecurityPanel } from './settings/SecurityPanel';

interface EnterpriseSettingItem {
  id: string;
  key: string;
  category: string;
  title: string;
  description: string;
  value: unknown;
  defaultValue: unknown;
  type: 'string' | 'number' | 'boolean' | 'select' | 'string[]';
  options: string[];
}

interface EnvMigrationReport {
  migratedAt: string | null;
  acknowledged: boolean;
  items: Array<{
    envVar: string;
    targetType: string;
    targetLabel: string;
    status: string;
  }>;
}

type SettingsTab =
  | 'all'
  | 'providers'
  | 'models'
  | 'mcp'
  | 'security';

interface SettingsModuleProps {
  state: CortexState;
  onUpdateSettings: (patch: Partial<RouterSettings>) => void;
  onResetWorkspace: () => void;
  onOpenWizard?: () => void;
}

const SETTINGS_CATEGORIES = [
  'All',
  'AI Providers',
  'Models',
  'Workspace',
  'Knowledge',
  'Memory',
  'Tools',
  'MCP Servers',
  'Security',
  'Integrations',
  'Advanced',
];

export function SettingsModule({
  state,
  onUpdateSettings,
  onResetWorkspace,
  onOpenWizard,
}: SettingsModuleProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [items, setItems] = useState<EnterpriseSettingItem[]>([]);
  const [migration, setMigration] = useState<EnvMigrationReport | null>(null);
  const [modelSyncSignal, setModelSyncSignal] = useState(0);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [arrayDrafts, setArrayDrafts] = useState<Record<string, string>>({});

  const loadSettings = useCallback(async () => {
    const [setRes, migRes] = await Promise.all([
      fetch('/api/enterprise/settings'),
      fetch('/api/enterprise/env-migration'),
    ]);
    if (setRes.ok) {
      const data = await setRes.json();
      setItems((data.settings ?? []) as EnterpriseSettingItem[]);
    }
    if (migRes.ok) {
      const mData = await migRes.json();
      setMigration(mData.report as EnvMigrationReport);
    }
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void loadSettings();
    });
    return () => cancelAnimationFrame(raf);
  }, [loadSettings]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (!q && selectedCategory !== 'All' && it.category !== selectedCategory) return false;
      if (q) {
        const hay = `${it.title} ${it.description} ${it.key} ${it.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, selectedCategory]);

  const updateSetting = async (key: string, value: unknown) => {
    setSavingKey(key);
    try {
      const res = await fetch('/api/enterprise/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((it) => (it.key === key ? { ...it, value } : it)));
        if (key === 'workspace.allowedScanRoots' && Array.isArray(value)) {
          onUpdateSettings({ allowedScanRoots: value as string[] });
        } else if (key === 'workspace.strictScanRoots' && typeof value === 'boolean') {
          onUpdateSettings({ strictScanRoots: value });
        } else if (key === 'security.redactSecretsOnIngest' && typeof value === 'boolean') {
          onUpdateSettings({ redactSecretsOnIngest: value });
        } else if (key === 'providers.localOnlyMode' && typeof value === 'boolean') {
          onUpdateSettings({ localOnlyMode: value });
        }
      }
    } finally {
      setSavingKey(null);
    }
  };

  const handleAcknowledgeMigration = async () => {
    const res = await fetch('/api/enterprise/env-migration', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge' }),
    });
    if (res.ok) {
      const data = await res.json();
      setMigration(data.report as EnvMigrationReport);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Enterprise Settings Platform
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Searchable configuration, encrypted Credential Vault, provider discovery, model registry, and audit controls.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenWizard && (
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Setup Wizard</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {state.settings.theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
            <span>{state.settings.theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            onClick={onResetWorkspace}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Workspace</span>
          </button>
        </div>
      </div>

      {/* Automatic Env-to-Settings Migration Review Banner */}
      {migration && migration.items.length > 0 && !migration.acknowledged && (
        <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Imported Configuration</span>
            </div>
            <div className="text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center gap-x-3 gap-y-1">
              {migration.items.map((item) => (
                <span key={item.envVar}>
                  ✓ {item.targetLabel} ({item.status === 'migrated' ? 'sealed in Vault' : 'verified'})
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleAcknowledgeMigration}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 whitespace-nowrap shrink-0"
          >
            Acknowledge
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            ['all', 'Searchable Settings', Sliders],
            ['providers', 'AI Providers', KeyRound],
            ['models', 'Model Registry', Cpu],
            ['mcp', 'MCP Servers', Server],
            ['security', 'Security & Vault', Shield],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: VS Code-style Searchable Settings */}
      {activeTab === 'all' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Settings (e.g., model, temperature, routing, vault, scan)..."
              className="w-full pl-10 pr-24 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
            <span className="absolute right-3.5 top-2.5 text-[11px] font-mono tabular-nums text-slate-400">
              {filteredItems.length} matches
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6 items-start">
            {/* Category Sidebar */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-2 space-y-0.5">
              {SETTINGS_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`w-full px-3 py-1.5 rounded-lg text-left text-xs font-medium transition-colors ${
                    !searchQuery.trim() && selectedCategory === cat
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Settings List */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No settings matched &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                filteredItems.map((it) => {
                  const isModified = JSON.stringify(it.value) !== JSON.stringify(it.defaultValue);
                  return (
                  <div key={it.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{it.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{it.key}</span>
                        {isModified && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => {
                                setArrayDrafts((d) => {
                                  const next = { ...d };
                                  delete next[it.key];
                                  return next;
                                });
                                void updateSetting(it.key, it.defaultValue);
                              }}
                              className="text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              Reset
                            </button>
                          </>
                        )}
                      </div>
                      <div className="mt-0.5 text-sm font-medium text-slate-900 dark:text-white">
                        {it.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {it.description}
                      </div>
                    </div>

                    <div className="shrink-0 sm:w-64">
                      {it.type === 'boolean' && (
                        <button
                          type="button"
                          disabled={savingKey === it.key}
                          onClick={() => updateSetting(it.key, !Boolean(it.value))}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                            Boolean(it.value)
                              ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500'
                          }`}
                        >
                          {Boolean(it.value) ? 'Enabled' : 'Disabled'}
                        </button>
                      )}

                      {it.type === 'select' && (
                        <select
                          value={String(it.value ?? '')}
                          disabled={savingKey === it.key}
                          onChange={(e) => updateSetting(it.key, e.target.value)}
                          className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        >
                          {it.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}

                      {it.type === 'number' && (
                        <input
                          type="number"
                          step="any"
                          value={Number(it.value ?? 0)}
                          onChange={(e) => updateSetting(it.key, Number(e.target.value))}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      )}

                      {it.type === 'string' && (
                        <input
                          value={String(it.value ?? '')}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row) =>
                                row.key === it.key ? { ...row, value: e.target.value } : row
                              )
                            )
                          }
                          onBlur={(e) => updateSetting(it.key, e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      )}

                      {it.type === 'string[]' && (
                        <input
                          value={
                            arrayDrafts[it.key] ??
                            (Array.isArray(it.value) ? (it.value as string[]).join(', ') : '')
                          }
                          onChange={(e) =>
                            setArrayDrafts((d) => ({ ...d, [it.key]: e.target.value }))
                          }
                          onBlur={(e) => {
                            const arr = e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            void updateSetting(it.key, arr);
                          }}
                          className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      )}
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'providers' && (
        <ProvidersPanel onModelsSynced={() => setModelSyncSignal((n) => n + 1)} />
      )}

      {activeTab === 'models' && <ModelsPanel refreshSignal={modelSyncSignal} />}

      {activeTab === 'mcp' && (
        <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
          <McpManagerPanel />
        </section>
      )}

      {activeTab === 'security' && <SecurityPanel />}
    </div>
  );
}
