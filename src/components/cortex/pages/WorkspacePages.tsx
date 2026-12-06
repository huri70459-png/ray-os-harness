'use client';

import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Database, KeyRound, Layers, Search, Server } from 'lucide-react';
import type { CortexState, InspectorTarget, KnowledgeTab, ModuleId } from '@/lib/types';
import { ProvidersPanel } from '../modules/settings/ProvidersPanel';
import { ModelsPanel } from '../modules/settings/ModelsPanel';
import { McpManagerPanel } from '../modules/settings/McpManagerPanel';

export function ProvidersPage() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <KeyRound className="w-4 h-4" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Providers
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configure cloud, gateway, and local model provider connections.
          </p>
        </div>
      </div>
      <ProvidersPanel />
    </div>
  );
}

export function ModelsPage() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <Layers className="w-4 h-4" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Models
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Browse discovered models, capabilities, context windows, and default routing selections.
          </p>
        </div>
      </div>
      <ModelsPanel />
    </div>
  );
}

export function McpPage() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <Server className="w-4 h-4" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            MCP
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage Model Context Protocol server transports, endpoints, and tool availability.
          </p>
        </div>
      </div>
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
        <McpManagerPanel />
      </section>
    </div>
  );
}

export function MemoryPage({
  state,
  onNavigate,
}: {
  state: CortexState;
  onNavigate: (
    mod: ModuleId,
    opts?: { knowledgeTab?: KnowledgeTab; inspector?: InspectorTarget }
  ) => void;
}) {
  const [query, setQuery] = useState('');

  const memories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.brainItems.filter((item) => {
      if (!q) return true;
      return `${item.title} ${item.content} ${item.folder} ${item.tags.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [state.brainItems, query]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Memory
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Episodic notes, pinned insights, and promoted agent memories across your workspace.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('knowledge', { knowledgeTab: 'brain' })}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <span>Open Full Knowledge Vault</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search stored memories, folders, or tags..."
          className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {memories.length === 0 ? (
          <div className="md:col-span-2 py-12 text-center text-xs text-slate-500 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
            No memory entries matched &ldquo;{query}&rdquo;.
          </div>
        ) : (
          memories.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                onNavigate('knowledge', {
                  knowledgeTab: 'brain',
                  inspector: { kind: 'brain', itemId: item.id },
                })
              }
              className="p-4 text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>{item.folder}</span>
                <span className="font-mono tabular-nums">
                  {new Date(item.updatedAt).toLocaleDateString()}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {item.title}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                {item.content}
              </p>
              {item.tags.length > 0 && (
                <div className="text-[11px] font-mono text-slate-400">
                  {item.tags.join(' · ')}
                </div>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
