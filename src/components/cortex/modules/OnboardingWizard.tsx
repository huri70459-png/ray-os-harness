'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  FolderOpen,
  KeyRound,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

interface WizardProvider {
  slug: string;
  name: string;
  description: string;
  category: string;
  baseUrl: string;
  defaultModel: string;
  requiresApiKey: boolean;
  hasSecret: boolean;
  maskedSecret: string;
  status: string;
}

interface WizardModel {
  id: string;
  providerSlug: string;
  providerName: string;
  modelId: string;
  displayName: string;
  contextWindow: number;
  capabilities: string[];
  isDefault: boolean;
}

interface OnboardingStateData {
  currentStep: number;
  completedSteps: number[];
  selectedProvider: string;
  selectedModel: string;
  workspaceFolder: string;
  knowledgeFolder: string;
  enabledFeatures: {
    mcp: boolean;
    localModels: boolean;
    memory: boolean;
    knowledge: boolean;
  };
  completed: boolean;
  dismissed: boolean;
}

interface OnboardingWizardProps {
  open: boolean;
  onClose: () => void;
  onCompleted?: () => void;
}

const STEP_LABELS = [
  'Select Provider',
  'Enter Credentials',
  'Discover Models',
  'Default Model',
  'Workspace',
  'Features',
  'Ready',
];

export function OnboardingWizard({ open, onClose, onCompleted }: OnboardingWizardProps) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const [step, setStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [providers, setProviders] = useState<WizardProvider[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [models, setModels] = useState<WizardModel[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [workspaceFolder, setWorkspaceFolder] = useState('~/workspace');
  const [knowledgeFolder, setKnowledgeFolder] = useState('~/cortex-vault');
  const [features, setFeatures] = useState({
    mcp: true,
    localModels: true,
    memory: true,
    knowledge: true,
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    const raf = requestAnimationFrame(() => {
      if (!active) return;
      setLoading(true);
      Promise.all([
        fetch('/api/enterprise/onboarding').then((r) => r.json()),
        fetch('/api/enterprise/providers').then((r) => r.json()),
        fetch('/api/enterprise/models').then((r) => r.json()),
      ])
        .then(([obRes, provRes, modRes]) => {
          if (!active) return;
          const ob = obRes.onboarding as OnboardingStateData | undefined;
          const provList = (provRes.providers ?? []) as WizardProvider[];
          const modList = (modRes.models ?? []) as WizardModel[];
          setProviders(provList);
          setModels(modList);

          if (ob) {
            setStep(ob.completed ? 1 : ob.currentStep || 1);
            setCompletedSteps(ob.completedSteps || []);
            setSelectedProvider(ob.selectedProvider || 'openai');
            const matchedProv = provList.find((p) => p.slug === (ob.selectedProvider || 'openai'));
            if (matchedProv) setBaseUrl(matchedProv.baseUrl);
            setSelectedModel(ob.selectedModel || matchedProv?.defaultModel || '');
            setWorkspaceFolder(ob.workspaceFolder || '~/workspace');
            setKnowledgeFolder(ob.knowledgeFolder || '~/cortex-vault');
            if (ob.enabledFeatures) setFeatures(ob.enabledFeatures);
          }
        })
        .catch(() => {
          if (active) setError('Unable to load setup wizard state.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    });

    return () => {
      active = false;
      cancelAnimationFrame(raf);
    };
  }, [open]);

  if (!open) return null;

  const activeProviderObj = providers.find((p) => p.slug === selectedProvider);
  const providerModels = models.filter((m) => m.providerSlug === selectedProvider);

  const persistProgress = async (nextStep: number, markCompleted = false) => {
    const nextCompleted = Array.from(new Set([...completedSteps, step]));
    setCompletedSteps(nextCompleted);
    await fetch('/api/enterprise/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        currentStep: nextStep,
        completedSteps: nextCompleted,
        selectedProvider,
        selectedModel,
        workspaceFolder,
        knowledgeFolder,
        enabledFeatures: features,
        ...(markCompleted ? { completed: true } : {}),
      }),
    });
  };

  const handleSelectProvider = (slug: string) => {
    setSelectedProvider(slug);
    const p = providers.find((x) => x.slug === slug);
    if (p) {
      setBaseUrl(p.baseUrl);
      setSelectedModel(p.defaultModel);
    }
    setApiKey('');
    setValidationMsg(null);
    setError(null);
  };

  const handleValidateAndSaveCredentials = async () => {
    setBusy(true);
    setError(null);
    setValidationMsg(null);
    try {
      const res = await fetch('/api/enterprise/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          slug: selectedProvider,
          baseUrl,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          enabled: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save provider configuration.');
        return;
      }
      if (data.health?.ok) {
        setValidationMsg(`Connected (${data.health.latencyMs}ms). Secret stored in AES-256-GCM Vault.`);
      } else {
        setValidationMsg(
          `Saved to Credential Vault. Connection check reported: ${data.health?.error || data.health?.status || 'unverified'}`
        );
      }
    } catch {
      setError('Network error while validating provider credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverModels = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/enterprise/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'sync_models', slug: selectedProvider }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Model discovery failed.');
        return;
      }
      const modRes = await fetch('/api/enterprise/models').then((r) => r.json());
      const allModels = (modRes.models ?? []) as WizardModel[];
      setModels(allModels);
      const firstMatch = allModels.find((m) => m.providerSlug === selectedProvider);
      if (firstMatch && !selectedModel) {
        setSelectedModel(firstMatch.modelId);
      }
    } catch {
      setError('Failed to synchronize models.');
    } finally {
      setBusy(false);
    }
  };

  const handleNext = async () => {
    setError(null);
    if (step === 2 && apiKey.trim()) {
      await handleValidateAndSaveCredentials();
    }
    if (step === 2) {
      await handleDiscoverModels();
    }
    if (step === 4 && selectedModel) {
      const target = providerModels.find((m) => m.modelId === selectedModel);
      if (target) {
        await fetch('/api/enterprise/models', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: target.id, isDefault: true, isFavorite: true }),
        });
      }
    }
    if (step < 7) {
      const next = step + 1;
      await persistProgress(next, next === 7);
      setStep(next);
    }
  };

  const handleFinish = async () => {
    setBusy(true);
    try {
      await persistProgress(7, true);
      onCompleted?.();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="CORTEX Setup Wizard"
    >
      <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">CORTEX Enterprise Setup</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Step {step} of 7 · {STEP_LABELS[step - 1]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close setup wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto">
          {STEP_LABELS.map((label, idx) => {
            const sNum = idx + 1;
            const active = sNum === step;
            const done = completedSteps.includes(sNum) || sNum < step;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(sNum)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : done
                    ? 'text-emerald-700 dark:text-emerald-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-mono tabular-nums">{sNum}.</span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading configuration state…</span>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold">Welcome to CORTEX</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Select your primary AI provider. Credentials are encrypted in the built-in Credential Vault—never written to environment files.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {providers.slice(0, 8).map((p) => {
                      const selected = selectedProvider === p.slug;
                      return (
                        <button
                          key={p.slug}
                          type="button"
                          onClick={() => handleSelectProvider(p.slug)}
                          className={`p-3.5 rounded-xl border text-left transition-colors ${
                            selected
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold">{p.name}</span>
                            <span className="text-[11px] font-mono text-slate-500 capitalize">
                              {p.category}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                            {p.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-indigo-500" />
                    <h3 className="text-base font-semibold">
                      Configure {activeProviderObj?.name ?? selectedProvider} Credentials
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Keys are sealed with AES-256-GCM in the Credential Vault and masked across all interfaces.
                  </p>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Endpoint Base URL
                      </label>
                      <input
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>

                    {activeProviderObj?.requiresApiKey !== false && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          API Key {activeProviderObj?.hasSecret ? `(Stored: ${activeProviderObj.maskedSecret})` : ''}
                        </label>
                        <input
                          type="password"
                          value={apiKey}
                          onChange={(e) => setApiKey(e.target.value)}
                          placeholder={
                            activeProviderObj?.hasSecret
                              ? 'Leave blank to keep stored vault key'
                              : 'Enter API key to store in Credential Vault'
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                        />
                      </div>
                    )}

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleValidateAndSaveCredentials}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Validate Connection</span>
                      </button>
                      {validationMsg && (
                        <span className="text-xs text-slate-600 dark:text-slate-300">{validationMsg}</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold">Discover Models</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Synchronized {providerModels.length} models for {activeProviderObj?.name ?? selectedProvider}.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDiscoverModels}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Refresh Discovery</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {providerModels.map((m) => (
                      <div
                        key={m.id}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950"
                      >
                        <div className="text-sm font-medium">{m.displayName}</div>
                        <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                          {(m.contextWindow / 1000).toFixed(0)}K context · {m.capabilities.join(' · ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-indigo-500" />
                    <h3 className="text-base font-semibold">Choose Default Model</h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Select the primary model used across Chat, Agents, and the AI Router.
                  </p>
                  <div className="space-y-2">
                    {providerModels.map((m) => {
                      const active = selectedModel === m.modelId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedModel(m.modelId)}
                          className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div>
                            <div className="text-sm font-medium">{m.displayName}</div>
                            <div className="text-xs text-slate-500 font-mono tabular-nums">
                              {m.modelId} · {(m.contextWindow / 1000).toFixed(0)}K ctx
                            </div>
                          </div>
                          {active && <Check className="w-4 h-4 text-indigo-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-indigo-500" />
                    <h3 className="text-base font-semibold">Configure Workspace & Knowledge Folders</h3>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Primary Workspace Folder
                      </label>
                      <input
                        value={workspaceFolder}
                        onChange={(e) => setWorkspaceFolder(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Knowledge Vault Folder
                      </label>
                      <input
                        value={knowledgeFolder}
                        onChange={(e) => setKnowledgeFolder(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 6 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-500" />
                    <h3 className="text-base font-semibold">Enable Enterprise Modules</h3>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {(
                      [
                        ['mcp', 'MCP Server Bridge', 'Expose Second Brain tools to desktop editors via Model Context Protocol.'],
                        ['localModels', 'Local Model Discovery', 'Auto-probe Ollama and LM Studio for private offline execution.'],
                        ['memory', 'Long-Term Episodic Memory', 'Persist agent checkpoints, decisions, and thread context in SQLite.'],
                        ['knowledge', 'Knowledge Engine Indexing', 'Chunk and index TXT, PDF, DOCX, CSV, and Markdown documents.'],
                      ] as const
                    ).map(([key, title, desc]) => (
                      <div key={key} className="p-3.5 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-medium">{title}</div>
                          <div className="text-xs text-slate-500">{desc}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFeatures((f) => ({ ...f, [key]: !f[key] }))}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                            features[key]
                              ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500'
                          }`}
                        >
                          {features[key] ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 7 && (
                <div className="py-4 space-y-4">
                  <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-6 h-6" />
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                      Ready to Launch CORTEX
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All settings are persisted in your encrypted SQLite workspace. You can adjust any setting later without touching configuration files.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-slate-500">Default Provider & Model</div>
                      <div className="mt-1 font-medium font-mono">
                        {selectedProvider} / {selectedModel || 'auto'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-slate-500">Workspace & Knowledge</div>
                      <div className="mt-1 font-medium font-mono truncate">
                        {workspaceFolder} · {knowledgeFolder}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span>Secrets sealed in AES-256-GCM Credential Vault with audit logging enabled.</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={step === 1 || busy}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            {step < 7 ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleFinish}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Launch CORTEX</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
