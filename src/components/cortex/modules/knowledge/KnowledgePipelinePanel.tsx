'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, Search, Upload } from 'lucide-react';

interface KnowledgeSourceRow {
  id: string;
  title: string;
  sourceType: string;
  chunkCount: number;
  status: string;
  progress: number;
  createdAt: string;
}

interface KnowledgeChunkHit {
  id: string;
  title: string;
  sourceType: string;
  idx: number;
  content: string;
  score: number;
}

export function KnowledgePipelinePanel({ projectId }: { projectId?: string | null }) {
  const [sources, setSources] = useState<KnowledgeSourceRow[]>([]);
  const [hits, setHits] = useState<KnowledgeChunkHit[]>([]);
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSources = useCallback(async () => {
    const url = projectId
      ? `/api/enterprise/knowledge?projectId=${encodeURIComponent(projectId)}`
      : '/api/enterprise/knowledge';
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await res.json();
    setSources((data.sources ?? []) as KnowledgeSourceRow[]);
  }, [projectId]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void loadSources();
    });
    return () => cancelAnimationFrame(raf);
  }, [loadSources]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const content = await file.text();
      const res = await fetch('/api/enterprise/knowledge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: file.name,
          filePath: file.name,
          content,
          projectId: projectId ?? null,
          redactSecrets: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Document ingestion failed.');
        return;
      }
      await loadSources();
    } catch {
      setError('Failed to read or ingest uploaded document.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/enterprise/knowledge?q=${encodeURIComponent(query.trim())}${
          projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''
        }`
      );
      if (!res.ok) return;
      const data = await res.json();
      setHits((data.hits ?? []) as KnowledgeChunkHit[]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Document Indexing Engine
          </h3>
          <p className="text-xs text-slate-500">
            Ingest TXT, Markdown, CSV, PDF, or DOCX files into chunked vector embeddings in SQLite.
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0">
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          <span>{uploading ? 'Indexing…' : 'Upload Document'}</span>
          <input
            type="file"
            accept=".txt,.md,.markdown,.csv,.pdf,.docx"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Search Indexed Chunks */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Semantic search across indexed document chunks..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          {searching ? 'Searching…' : 'Search Chunks'}
        </button>
      </form>

      {hits.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500">Top Indexed Matches</div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {hits.map((h) => (
              <div key={h.id} className="p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2 text-slate-500">
                  <span className="font-medium text-slate-900 dark:text-white">
                    {h.title} · Chunk #{h.idx + 1}
                  </span>
                  <span className="font-mono tabular-nums">Score {h.score.toFixed(2)}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 line-clamp-3">{h.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Indexed Sources List */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-500">Indexed Sources ({sources.length})</div>
        {sources.length === 0 ? (
          <div className="text-xs text-slate-500">
            No multi-format documents indexed yet. Upload a TXT, Markdown, CSV, PDF, or DOCX file above.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {sources.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{s.title}</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono uppercase text-slate-500">{s.sourceType}</span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500 shrink-0">
                  <span>{s.chunkCount} chunks</span>
                  <span className="capitalize">{s.status} ({s.progress}%)</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
