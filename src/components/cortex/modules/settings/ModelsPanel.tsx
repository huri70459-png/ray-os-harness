'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Pin, RefreshCw, Search, Star } from 'lucide-react';

interface RegistryModel {
  id: string;
  providerId: string;
  providerSlug: string;
  providerName: string;
  providerStatus: string;
  modelId: string;
  displayName: string;
  contextWindow: number;
  capabilities: string[];
  inputCostPer1M: number;
  outputCostPer1M: number;
  isFavorite: boolean;
  isDefault: boolean;
  isPinned: boolean;
}

export function ModelsPanel({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [models, setModels] = useState<RegistryModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const [capabilityFilter, setCapabilityFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'context' | 'cost'>('default');
  const [syncing, setSyncing] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);

  const ROW_HEIGHT = 56;
  const VIEWPORT_HEIGHT = 460;
  const OVERSCAN = 6;

  const loadModels = useCallback(async () => {
    try {
      const res = await fetch('/api/enterprise/models');
      if (!res.ok) return;
      const data = await res.json();
      setModels((data.models ?? []) as RegistryModel[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void loadModels();
    });
    return () => cancelAnimationFrame(raf);
  }, [loadModels, refreshSignal]);

  const providersList = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of models) map.set(m.providerSlug, m.providerName);
    return Array.from(map.entries());
  }, [models]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = models.filter((m) => {
      if (providerFilter !== 'all' && m.providerSlug !== providerFilter) return false;
      if (favoritesOnly && !m.isFavorite) return false;
      if (capabilityFilter !== 'all' && !m.capabilities.includes(capabilityFilter)) return false;
      if (q) {
        const hay = `${m.displayName} ${m.modelId} ${m.providerName} ${m.capabilities.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.displayName.localeCompare(b.displayName));
    }
    if (sortBy === 'context') {
      return [...list].sort((a, b) => b.contextWindow - a.contextWindow);
    }
    if (sortBy === 'cost') {
      return [...list].sort(
        (a, b) => a.inputCostPer1M + a.outputCostPer1M - (b.inputCostPer1M + b.outputCostPer1M)
      );
    }
    return list;
  }, [models, query, providerFilter, favoritesOnly, capabilityFilter, sortBy]);

  const toggleFlag = async (
    id: string,
    patch: { isFavorite?: boolean; isDefault?: boolean; isPinned?: boolean }
  ) => {
    const res = await fetch('/api/enterprise/models', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      await loadModels();
    }
  };

  const handleSyncSelected = async () => {
    setSyncing(true);
    try {
      const target = providerFilter === 'all' ? 'openai' : providerFilter;
      await fetch('/api/enterprise/models', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providerSlug: target }),
      });
      await loadModels();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cherry Studio-inspired Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter models or capabilities..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </div>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <option value="all">All Providers</option>
            {providersList.map(([slug, name]) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={capabilityFilter}
            onChange={(e) => setCapabilityFilter(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <option value="all">All Capabilities</option>
            <option value="vision">Vision</option>
            <option value="reasoning">Reasoning</option>
            <option value="streaming">Streaming</option>
            <option value="tool_use">Tool Use</option>
            <option value="embeddings">Embeddings</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <option value="default">Sort: Default & Pinned</option>
            <option value="name">Sort: Name</option>
            <option value="context">Sort: Context Window</option>
            <option value="cost">Sort: Lowest Cost</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
              favoritesOnly
                ? 'border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            <span>Favorites</span>
          </button>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncSelected}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync Catalog</span>
          </button>
        </div>
      </div>

      {/* Model Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading discovered models…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No models match your current filter. Try clearing the search or syncing a provider.
          </div>
        ) : (
          (() => {
            const totalRows = filtered.length;
            const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT);
            const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
            const endIdx = Math.min(totalRows, startIdx + visibleCount + OVERSCAN * 2);
            const visibleRows = filtered.slice(startIdx, endIdx);
            const topSpacer = startIdx * ROW_HEIGHT;
            const bottomSpacer = Math.max(0, (totalRows - endIdx) * ROW_HEIGHT);

            return (
              <div
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                className="overflow-x-auto max-h-[460px] overflow-y-auto"
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-medium">
                    <tr>
                      <th className="py-2.5 px-4">Provider</th>
                      <th className="py-2.5 px-4">Model</th>
                      <th className="py-2.5 px-4 text-right">Context Window</th>
                      <th className="py-2.5 px-4">Capabilities</th>
                      <th className="py-2.5 px-4 text-right">Pricing (1M)</th>
                      <th className="py-2.5 px-4 text-right">
                        Actions · <span className="font-mono tabular-nums">{totalRows}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {topSpacer > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={6} style={{ height: topSpacer }} className="p-0 border-0" />
                      </tr>
                    )}
                    {visibleRows.map((m) => (
                      <tr
                        key={m.id}
                        style={{ height: ROW_HEIGHT }}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2 px-4 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {m.providerName}
                        </td>
                        <td className="py-2 px-4">
                          <div className="font-medium text-slate-900 dark:text-white leading-tight">{m.displayName}</div>
                          <div className="font-mono text-[11px] text-slate-500 leading-tight">{m.modelId}</div>
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {m.contextWindow.toLocaleString()}
                        </td>
                        <td className="py-2 px-4 text-slate-500 dark:text-slate-400">
                          {m.capabilities.join(' · ')}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {m.inputCostPer1M === 0 && m.outputCostPer1M === 0
                            ? 'Local / Free'
                            : `$${m.inputCostPer1M.toFixed(2)} / $${m.outputCostPer1M.toFixed(2)}`}
                        </td>
                        <td className="py-2 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleFlag(m.id, { isFavorite: !m.isFavorite })}
                              title="Favorite model"
                              className={`p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                m.isFavorite ? 'text-amber-500' : 'text-slate-400'
                              }`}
                            >
                              <Star className="w-3.5 h-3.5" fill={m.isFavorite ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleFlag(m.id, { isPinned: !m.isPinned })}
                              title="Pin model"
                              className={`p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                m.isPinned ? 'text-indigo-500' : 'text-slate-400'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleFlag(m.id, { isDefault: true })}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border whitespace-nowrap ${
                                m.isDefault
                                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {m.isDefault && <Check className="w-3 h-3" />}
                              <span>{m.isDefault ? 'Default' : 'Set Default'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {bottomSpacer > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={6} style={{ height: bottomSpacer }} className="p-0 border-0" />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
