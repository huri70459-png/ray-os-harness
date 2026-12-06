'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Clock,
  Cpu,
  FileCode2,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  RunDetailView,
  RunPendingTool,
  RunStatus,
  RunSummaryView,
  RuntimeAgentOption,
} from '@/lib/types';

interface RuntimeModuleProps {
  initialRunId: string | null;
  initialAgentId: string | null;
  onAddLog: (entry: { source: 'Router' | 'Librarian' | 'Agent' | 'Workflow' | 'Privacy' | 'RAG'; level: 'info' | 'success' | 'warn' | 'error'; message: string; detail?: string }) => void;
}

const ACTIVE_STATUSES: RunStatus[] = ['planning', 'awaiting_plan', 'running', 'awaiting_tool'];

const STATUS_STYLES: Record<RunStatus, string> = {
  planning: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  awaiting_plan: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  running: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  awaiting_tool: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
  succeeded: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  failed: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  cancelled: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

const KIND_STYLES: Record<string, string> = {
  model: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  tool: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
  plan: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  judge: 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
  delegate: 'bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300',
  compact: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

const DECISION_STYLES: Record<string, string> = {
  allow: 'text-emerald-600 dark:text-emerald-400',
  ask: 'text-amber-600 dark:text-amber-400',
  deny: 'text-red-600 dark:text-red-400',
};

function StatusBadge({ status }: { status: RunStatus }) {
  const live = status === 'running' || status === 'planning';
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLES[status] ?? STATUS_STYLES.cancelled}`}>
      {live && <Loader2 className="w-3 h-3 animate-spin" />}
      {status}
    </span>
  );
}

function prettyJson(raw: string, max = 700): string {
  try {
    const parsed = JSON.parse(raw);
    const out = JSON.stringify(parsed, null, 1);
    return out.length > max ? `${out.slice(0, max)}...` : out;
  } catch {
    return raw.length > max ? `${raw.slice(0, max)}...` : raw;
  }
}

function parsePending(stateJson: string): RunPendingTool | null {
  try {
    const st = JSON.parse(stateJson || '{}') as { pending?: RunPendingTool };
    return st.pending ?? null;
  } catch {
    return null;
  }
}

export function RuntimeModule({ initialRunId, initialAgentId, onAddLog }: RuntimeModuleProps) {
  const [agents, setAgents] = useState<RuntimeAgentOption[]>([]);
  const [runs, setRuns] = useState<RunSummaryView[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(initialRunId);
  const [detail, setDetail] = useState<RunDetailView | null>(null);
  const [planEdit, setPlanEdit] = useState('');
  const [task, setTask] = useState('');
  const [formAgentId, setFormAgentId] = useState<string>(initialAgentId ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [undoInfo, setUndoInfo] = useState<string | null>(null);
  const [artifactVersion, setArtifactVersion] = useState<Record<string, number>>({});
  const bootstrapped = useRef(false);

  // ---- Load agent catalog
  useEffect(() => {
    fetch('/api/agents')
      .then((r) => {
        if (r.status === 401) {
          setLocked(true); // runtime API fails closed without an owner session
          return null;
        }
        return r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`));
      })
      .then((j: { agents: RuntimeAgentOption[] } | null) => {
        if (j) {
          setAgents(j.agents);
          setFormAgentId((cur) => cur || j.agents[0]?.id || '');
        }
      })
      .catch((e) => setError(`Agents: ${(e as Error).message}`));
  }, []);

  // ---- Load run list
  const refreshRuns = useCallback(() => {
    fetch('/api/runs')
      .then((r) => {
        if (r.status === 401) {
          setLocked(true);
          return null;
        }
        return r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`));
      })
      .then((j: { runs: RunSummaryView[] } | null) => {
        if (j) setRuns(j.runs);
      })
      .catch(() => {
        /* transient */
      });
  }, []);

  useEffect(() => {
    refreshRuns();
  }, [refreshRuns]);

  // ---- Select initial run when the list arrives
  useEffect(() => {
    if (bootstrapped.current) return;
    if (initialRunId || runs.length === 0) return;
    bootstrapped.current = true;
    const raf = requestAnimationFrame(() => {
      setSelectedRunId((cur) => cur ?? runs[0].id);
    });
    return () => cancelAnimationFrame(raf);
  }, [initialRunId, runs]);

  // ---- Load + poll selected run detail (1.5s while active, per blueprint)
  const fetchDetail = useCallback(async (runId: string) => {
    try {
      const r = await fetch(`/api/runs/${runId}`);
      if (r.status === 401) {
        setLocked(true);
        return;
      }
      if (!r.ok) return;
      const j = (await r.json()) as RunDetailView;
      setDetail(j);
    } catch {
      /* transient */
    }
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setUndoInfo(null);
      setPlanEdit('');
      if (!selectedRunId || locked) {
        setDetail(null);
      } else {
        void fetchDetail(selectedRunId);
      }
    });
    if (!selectedRunId || locked) {
      return () => cancelAnimationFrame(raf);
    }
    const id = window.setInterval(() => {
      void fetchDetail(selectedRunId);
    }, 1500);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(id);
    };
  }, [selectedRunId, fetchDetail, locked]);

  // Pause polling once terminal + refresh the list right away
  useEffect(() => {
    if (!detail) return;
    if (!ACTIVE_STATUSES.includes(detail.status)) refreshRuns();
  }, [detail?.status, detail?.id, refreshRuns, detail]);

  const anyActive = useMemo(() => runs.some((r) => ACTIVE_STATUSES.includes(r.status)), [runs]);

  // ---- Poll the run list a bit faster while anything is active
  useEffect(() => {
    if (locked) return;
    const id = window.setInterval(refreshRuns, anyActive ? 3000 : 10_000);
    return () => window.clearInterval(id);
  }, [refreshRuns, anyActive, locked]);

  // ---- Start a run
  const handleStartRun = async () => {
    if (!formAgentId || !task.trim()) return;
    setBusy('start');
    setError(null);
    try {
      const r = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agentId: formAgentId, task: task.trim(), projectId: null }),
      });
      const j = (await r.json()) as { id?: string; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? `HTTP ${r.status}`);
      const agentName = agents.find((a) => a.id === formAgentId)?.name ?? formAgentId;
      onAddLog({
        source: 'Agent',
        level: 'info',
        message: `Started durable run ${j.id.slice(0, 8)} (${agentName})`,
        detail: 'Status planning/running — trace in Runtime Console',
      });
      setTask('');
      setSelectedRunId(j.id);
      refreshRuns();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // ---- Run actions
  const postAction = async (runId: string, body: Record<string, unknown>, label: string) => {
    setBusy(label);
    setError(null);
    try {
      const r = await fetch(`/api/runs/${runId}/action`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as Record<string, unknown>;
      if (!r.ok) throw new Error(String(j.error ?? `HTTP ${r.status}`));
      return j;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handlePlanDecision = async (approve: boolean) => {
    if (!detail) return;
    const j = await postAction(detail.id, {
      type: 'plan',
      approve,
      ...(approve && planEdit.trim() && planEdit.trim() !== detail.plan ? { editedPlan: planEdit.trim() } : {}),
    }, 'plan');
    if (j) {
      onAddLog({
        source: 'Agent',
        level: approve ? 'success' : 'warn',
        message: `Plan ${approve ? 'approved' : 'rejected'} for run ${detail.id.slice(0, 8)}`,
        detail: approve ? 'Run resumed from approved plan' : 'Run cancelled',
      });
    }
  };

  const handleToolDecision = async (approve: boolean) => {
    if (!detail) return;
    const j = await postAction(detail.id, { type: 'tool', approve }, 'tool');
    if (j) {
      onAddLog({
        source: 'Agent',
        level: approve ? 'success' : 'warn',
        message: `Tool call ${approve ? 'approved' : 'denied'} on run ${detail.id.slice(0, 8)}`,
        detail: 'Gate re-checked server-side before execution',
      });
    }
  };

  const handleUndo = async () => {
    if (!detail) return;
    setBusy('undo');
    setError(null);
    try {
      const r = await fetch(`/api/runs/${detail.id}/action`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'undo' }),
      });
      const j = (await r.json()) as { restored?: string[]; skipped?: { tool: string; targetId: string; reason: string }[]; error?: string };
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      const skipNote = j.skipped?.length
        ? ` · skipped ${j.skipped.length} (${j.skipped.map((s) => `${s.tool}: ${s.reason}`).join('; ')})`
        : '';
      setUndoInfo(
        j.restored?.length || j.skipped?.length
          ? `Restored: ${j.restored?.length ?? 0} target(s)${skipNote}`
          : 'Nothing to restore'
      );
      onAddLog({
        source: 'Agent',
        level: 'success',
        message: `Undo applied on run ${detail.id.slice(0, 8)}`,
        detail: j.restored?.length
          ? `Restored ${j.restored.length} checkpoint(s)${j.skipped?.length ? `, skipped ${j.skipped.length}` : ''}`
          : 'No restorable checkpoints',
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    if (!detail) return;
    const j = await postAction(detail.id, { type: 'cancel' }, 'cancel');
    if (j) {
      onAddLog({ source: 'Agent', level: 'warn', message: `Run ${detail.id.slice(0, 8)} cancelled by operator` });
    }
  };

  const selectedAgent = agents.find((a) => a.id === (detail?.agentId ?? formAgentId));
  const formAgent = agents.find((a) => a.id === formAgentId) ?? null;
  const pending = detail ? parsePending(detail.stateJson) : null;
  const artifactGroups = useMemo(() => {
    if (!detail) return [] as { key: string; title: string; kind: string; versions: RunDetailView['artifacts'] }[];
    const byKey = new Map<string, RunDetailView['artifacts']>();
    for (const a of detail.artifacts) {
      const list = byKey.get(a.key) ?? [];
      list.push(a);
      byKey.set(a.key, list);
    }
    return [...byKey.entries()].map(([key, versions]) => ({
      key,
      title: versions[0].title,
      kind: versions[0].kind,
      versions: [...versions].sort((a, b) => b.version - a.version),
    }));
  }, [detail]);

  const openCheckpoints = detail?.checkpoints.filter((c) => !c.restoredAt).length ?? 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Cpu className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Runtime Console
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl">
              Durable agent runs: plan approval, permission-gated tool calls, delegation, judge, versioned artifacts and undo —
              all steps persisted in SQLite and resumable across restarts.
            </p>
          </div>
          {anyActive && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <CircleDot className="w-3.5 h-3.5 animate-pulse" />
              live polling 1.5s
            </span>
          )}
        </div>

        {error && (
          <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {locked ? (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                Runtime locked — owner session required
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-300/90 max-w-2xl">
                The agent runtime API now fails closed: every call to <span className="font-mono">/api/runs</span>,{' '}
                <span className="font-mono">/api/runs/:id</span>, <span className="font-mono">/api/runs/:id/action</span> and{' '}
                <span className="font-mono">/api/agents</span> must carry a signed-in owner session. No owner account
                exists yet — bootstrap one from a trusted host via <span className="font-mono">POST /api/auth/setup</span>{' '}
                (email + password ≥ 8 chars), then sign in with{' '}
                <span className="font-mono">POST /api/auth/login</span> and reload this console. Until then, no runs can
                be listed, started, approved, cancelled or undone — by design.
              </p>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4 items-start">
          {/* Left: start form + run list */}
          <div className="space-y-4 min-w-0">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Start a Run</div>
              <div>
                <label htmlFor="runtime-agent" className="text-[11px] font-medium text-slate-500 block mb-1">
                  Agent (server-side definitions)
                </label>
                <select
                  id="runtime-agent"
                  value={formAgentId}
                  onChange={(e) => setFormAgentId(e.target.value)}
                  className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  {agents.length === 0 && <option value="">loading...</option>}
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.id}){a.requirePlanApproval ? ' · plan approval' : ''}
                    </option>
                  ))}
                </select>
              </div>
              {formAgentId && formAgent && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="flex flex-wrap gap-1">
                    {formAgent.tools.map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px]">
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>fs: {formAgent.permissions.fs}</span>
                    <span>shell: {formAgent.permissions.shell}</span>
                    <span>
                      budget: {formAgent.budget.maxTokensPerRun.toLocaleString()} tok · $
                      {formAgent.budget.maxCostUsd.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="runtime-task" className="text-[11px] font-medium text-slate-500 block mb-1">
                  Task
                </label>
                <textarea
                  id="runtime-task"
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  rows={3}
                  placeholder='e.g. "Research what the runtime stores about the permission gate and save a summary artifact."'
                  className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 resize-y"
                />
              </div>
              <button
                type="button"
                onClick={handleStartRun}
                disabled={busy === 'start' || !formAgentId || !task.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busy === 'start' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Start Run
              </button>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Recent Runs</div>
                <button type="button" onClick={refreshRuns} className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline">
                  refresh
                </button>
              </div>
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {runs.length === 0 && (
                  <div className="text-[11px] text-slate-400 py-3 text-center">No runs yet — start one above.</div>
                )}
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRunId(r.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                      selectedRunId === r.id
                        ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40'
                        : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-slate-400 truncate">{r.id.slice(0, 10)}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
                      {r.agentId}
                      {r.depth > 0 && <span className="text-slate-400"> · depth {r.depth}</span>}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{r.task}</div>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Right: run detail */}
          <div className="space-y-4 min-w-0">
            {!detail && (
              <section className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-xs text-slate-400">
                Select or start a run to see its trace, approvals, artifacts and undo history.
              </section>
            )}

            {detail && (
              <>
                {/* Run header */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="text-sm font-semibold truncate">
                        {selectedAgent?.name ?? detail.agentId}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">{detail.id.slice(0, 12)}</span>
                      {detail.parentRunId && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300">
                          child · depth {detail.depth}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={detail.status} />
                      {ACTIVE_STATUSES.includes(detail.status) && (
                        <button
                          type="button"
                          onClick={handleCancel}
                          disabled={busy === 'cancel'}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                        >
                          <Square className="w-3 h-3" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{detail.task}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {new Date(detail.createdAt).toLocaleTimeString()}
                    </span>
                    <span>{detail.tokensUsed.toLocaleString()} tok</span>
                    <span>${detail.costUsd.toFixed(4)}</span>
                    <span>{detail.steps.length} steps</span>
                  </div>
                  {detail.error && (
                    <div className="text-xs text-red-600 dark:text-red-400 font-mono bg-red-50 dark:bg-red-950/40 rounded-md px-2.5 py-1.5">
                      {detail.error}
                    </div>
                  )}
                </section>

                {/* Plan approval card */}
                {detail.status === 'awaiting_plan' && (
                  <section className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      <ShieldCheck className="w-4 h-4" />
                      Plan Approval Required
                    </div>
                    <textarea
                      value={planEdit || detail.plan || ''}
                      onChange={(e) => setPlanEdit(e.target.value)}
                      rows={6}
                      className="w-full text-xs font-mono rounded-lg border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-950 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500/40 resize-y"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handlePlanDecision(true)}
                        disabled={busy === 'plan'}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {busy === 'plan' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Approve &amp; Run
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePlanDecision(false)}
                        disabled={busy === 'plan'}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                      <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80 self-center">
                        You can edit the plan before approving.
                      </span>
                    </div>
                  </section>
                )}

                {/* Tool approval card */}
                {detail.status === 'awaiting_tool' && pending && (
                  <section className="rounded-xl border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-orange-700 dark:text-orange-300">
                      <ShieldCheck className="w-4 h-4" />
                      Tool Approval Required
                    </div>
                    <div className="text-xs">
                      <span className="font-mono font-semibold">{pending.tool}</span>
                      <span className="text-slate-500"> wants to run with args:</span>
                    </div>
                    <pre className="text-[11px] font-mono bg-white dark:bg-slate-950 border border-orange-200 dark:border-orange-900 rounded-lg px-2.5 py-2 overflow-x-auto whitespace-pre-wrap">
                      {JSON.stringify(pending.args, null, 1)}
                    </pre>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleToolDecision(true)}
                        disabled={busy === 'tool'}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {busy === 'tool' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolDecision(false)}
                        disabled={busy === 'tool'}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Deny
                      </button>
                    </div>
                  </section>
                )}

                {/* Result */}
                {detail.status === 'succeeded' && detail.result && (
                  <section className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      Final Result
                    </div>
                    <div className="text-xs prose prose-xs dark:prose-invert max-w-none">
                      <ReactMarkdown>{detail.result}</ReactMarkdown>
                    </div>
                  </section>
                )}

                {/* Artifacts */}
                {artifactGroups.length > 0 && (
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <FileCode2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Artifacts ({detail.artifacts.length} versions total)
                    </div>
                    {artifactGroups.map((g) => {
                      const chosen = g.versions.find((v) => v.version === (artifactVersion[g.key] ?? g.versions[0].version)) ?? g.versions[0];
                      return (
                        <div key={g.key} className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 flex-wrap">
                            <div className="text-xs font-medium truncate">
                              {g.title}
                              <span className="ml-2 font-mono text-[10px] text-slate-400">{g.key}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="sr-only" htmlFor={`ver-${g.key}`}>
                                Artifact version
                              </label>
                              <select
                                id={`ver-${g.key}`}
                                value={chosen.version}
                                onChange={(e) =>
                                  setArtifactVersion((prev) => ({ ...prev, [g.key]: Number(e.target.value) }))
                                }
                                className="text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1"
                              >
                                {g.versions.map((v) => (
                                  <option key={v.id} value={v.version}>
                                    v{v.version}
                                  </option>
                                ))}
                              </select>
                              <span className="text-[10px] text-slate-400 font-mono">{g.kind}</span>
                            </div>
                          </div>
                          <div className="px-3 py-2 max-h-64 overflow-y-auto">
                            {chosen.kind === 'markdown' ? (
                              <div className="text-xs prose prose-xs dark:prose-invert max-w-none">
                                <ReactMarkdown>{chosen.content}</ReactMarkdown>
                              </div>
                            ) : (
                              <pre className="text-[11px] font-mono whitespace-pre-wrap">{chosen.content}</pre>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}

                {/* Checkpoints + undo */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Checkpoints ({openCheckpoints} open / {detail.checkpoints.length} total)
                    </div>
                    <button
                      type="button"
                      onClick={handleUndo}
                      disabled={busy === 'undo' || detail.checkpoints.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {busy === 'undo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                      Undo Run
                    </button>
                  </div>
                  {undoInfo && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">{undoInfo}</div>
                  )}
                  {detail.checkpoints.length === 0 && (
                    <div className="text-[11px] text-slate-400">
                      No checkpoints yet. Write tools (brain.update) snapshot their target before executing.
                    </div>
                  )}
                  <div className="space-y-1">
                    {detail.checkpoints.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-slate-500">
                          step {c.stepIdx} · {c.tool} → {c.targetId}
                        </span>
                        {c.restoredAt ? (
                          <span className="text-emerald-600 dark:text-emerald-400">restored</span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">open</span>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                {/* Steps trace */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <CircleDot className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Execution Trace ({detail.steps.length} steps)
                  </div>
                  <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                    {detail.steps.map((s) => (
                      <details key={s.id} className="rounded-lg border border-slate-200 dark:border-slate-800 group">
                        <summary className="px-2.5 py-2 flex items-center gap-2 cursor-pointer select-none text-[11px] list-none [&::-webkit-details-marker]:hidden">
                          <ChevronDown className="w-3 h-3 text-slate-400 transition-transform group-open:rotate-180" />
                          <span className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${KIND_STYLES[s.kind] ?? KIND_STYLES.compact}`}>
                            {s.kind}
                          </span>
                          {s.name && <span className="font-mono text-slate-600 dark:text-slate-300 truncate max-w-[180px]">{s.name}</span>}
                          {s.decision && (
                            <span className={`font-semibold ${DECISION_STYLES[s.decision] ?? ''}`}>{s.decision}</span>
                          )}
                          <span className="ml-auto flex items-center gap-2.5 text-slate-400 font-mono tabular-nums shrink-0">
                            <span>{s.tokens.toLocaleString()} tok</span>
                            <span>${s.costUsd.toFixed(4)}</span>
                            {s.latencyMs > 0 && <span>{(s.latencyMs / 1000).toFixed(1)}s</span>}
                          </span>
                        </summary>
                        <div className="px-2.5 pb-2 space-y-1.5">
                          {s.kind === 'plan' && (
                            <pre className="text-[11px] font-mono whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 rounded-md px-2 py-1.5 max-h-40 overflow-y-auto">
                              {s.outputJson}
                            </pre>
                          )}
                          {s.kind !== 'plan' && (
                            <>
                              {s.inputJson !== 'null' && (
                                <div>
                                  <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">input</div>
                                  <pre className="text-[11px] font-mono whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 rounded-md px-2 py-1.5 max-h-32 overflow-y-auto">
                                    {prettyJson(s.inputJson, 400)}
                                  </pre>
                                </div>
                              )}
                              <div>
                                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">output</div>
                                <pre className="text-[11px] font-mono whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 rounded-md px-2 py-1.5 max-h-48 overflow-y-auto">
                                  {prettyJson(s.outputJson, 900)}
                                </pre>
                              </div>
                            </>
                          )}
                        </div>
                      </details>
                    ))}
                    {detail.steps.length === 0 && (
                      <div className="text-[11px] text-slate-400 py-2">
                        {ACTIVE_STATUSES.includes(detail.status) ? 'Waiting for first step...' : 'No steps recorded.'}
                      </div>
                    )}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
