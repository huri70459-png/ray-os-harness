'use client';

import React from 'react';
import { Plug, Terminal } from 'lucide-react';
import type { CortexState } from '@/lib/types';
import { McpManagerPanel } from './settings/McpManagerPanel';

interface PluginsModuleProps {
  state: CortexState;
  onTogglePlugin: (id: string) => void;
}

export function PluginsModule({ state, onTogglePlugin }: PluginsModuleProps) {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          MCP Servers & Integrations
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Visually administer Model Context Protocol servers and workspace connectors with encrypted vault credentials.
        </p>
      </div>

      {/* Visual MCP Server Manager (No Raw JSON) */}
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
        <McpManagerPanel />
      </section>

      {/* Workspace Plugin Directory */}
      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Workspace Integrations
          </h2>
          <p className="text-xs text-slate-500">
            Enable or disable built-in source connectors for projects and Brain ingestion.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.plugins.map((plugin) => (
            <div
              key={plugin.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {plugin.category === 'Protocol' ? (
                      <Terminal className="w-4 h-4 text-indigo-500" />
                    ) : (
                      <Plug className="w-4 h-4 text-slate-400" />
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{plugin.name}</h3>
                  </div>
                  <span className="text-xs text-slate-500">{plugin.category}</span>
                </div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {plugin.description}
                </p>
                <div className="mt-2.5 text-xs font-mono text-slate-400">
                  Scopes: {plugin.scopes.join(' · ')}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span
                  className={`text-xs font-medium ${
                    plugin.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {plugin.connected ? 'Connected' : 'Disconnected'}
                </span>
                <button
                  type="button"
                  onClick={() => onTogglePlugin(plugin.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    plugin.connected
                      ? 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-500'
                  }`}
                >
                  {plugin.connected ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
