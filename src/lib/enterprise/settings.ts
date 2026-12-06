// Enterprise VS Code-style Searchable Settings Platform & Env-to-Settings Migration Engine.
// Eliminates user-facing .env editing by storing all configuration in SQLite + Credential Vault.

import { db, getSetting, recordAuditEvent, upsertSetting } from '@/lib/db';
import { ensureProvidersSeeded } from './providers';
import { storeProviderSecret } from './vault';

export type SettingCategory =
  | 'AI Providers'
  | 'Models'
  | 'Workspace'
  | 'Knowledge'
  | 'Memory'
  | 'Tools'
  | 'MCP Servers'
  | 'Security'
  | 'Integrations'
  | 'Advanced';

export const SETTING_CATEGORIES: SettingCategory[] = [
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

export interface EnterpriseSetting {
  id: string;
  key: string;
  category: SettingCategory;
  title: string;
  description: string;
  value: unknown;
  defaultValue: unknown;
  type: 'string' | 'number' | 'boolean' | 'select' | 'string[]';
  options: string[];
  visible: boolean;
  searchable: boolean;
  updatedAt: string;
}

interface SettingSeed {
  key: string;
  category: SettingCategory;
  title: string;
  description: string;
  defaultValue: unknown;
  type: 'string' | 'number' | 'boolean' | 'select' | 'string[]';
  options?: string[];
}

const DEFAULT_SETTINGS: SettingSeed[] = [
  // AI Providers
  {
    key: 'providers.autoDiscovery',
    category: 'AI Providers',
    title: 'Automatic Provider Discovery',
    description: 'Automatically probe local inference endpoints (Ollama, LM Studio) on startup.',
    defaultValue: true,
    type: 'boolean',
  },
  {
    key: 'providers.connectionTimeoutMs',
    category: 'AI Providers',
    title: 'Provider Request Timeout (ms)',
    description: 'Maximum network timeout before falling back to secondary provider.',
    defaultValue: 30000,
    type: 'number',
  },
  {
    key: 'providers.localOnlyMode',
    category: 'AI Providers',
    title: 'Strict Local-Only Inference',
    description: 'Restrict all model routing to local providers (Ollama, LM Studio) and block cloud calls.',
    defaultValue: false,
    type: 'boolean',
  },
  // Models
  {
    key: 'models.default',
    category: 'Models',
    title: 'Default Model',
    description: 'Primary model selected automatically for new chats and autonomous runs.',
    defaultValue: 'openai/gpt-4o',
    type: 'string',
  },
  {
    key: 'models.routingStrategy',
    category: 'Models',
    title: 'Model Routing Strategy',
    description: 'Strategy used by the AI Router when selecting among enabled providers.',
    defaultValue: 'fallback',
    type: 'select',
    options: ['default', 'fallback', 'round-robin', 'cost-optimized', 'latency-optimized', 'capability'],
  },
  {
    key: 'models.fallback',
    category: 'Models',
    title: 'Fallback Model',
    description: 'Secondary model invoked automatically when the default provider is unavailable.',
    defaultValue: 'gemini/gemini-2.5-flash',
    type: 'string',
  },
  {
    key: 'models.temperature',
    category: 'Models',
    title: 'Temperature',
    description: 'Default sampling temperature across chat and reasoning tasks (0.0 to 1.5).',
    defaultValue: 0.3,
    type: 'number',
  },
  {
    key: 'models.maxOutputTokens',
    category: 'Models',
    title: 'Default Max Output Tokens',
    description: 'Default completion token cap for model requests.',
    defaultValue: 4096,
    type: 'number',
  },
  // Workspace
  {
    key: 'workspace.rootFolder',
    category: 'Workspace',
    title: 'Primary Workspace Folder',
    description: 'Default workspace directory indexed by project scanners and coding agents.',
    defaultValue: '~/workspace',
    type: 'string',
  },
  {
    key: 'workspace.allowedScanRoots',
    category: 'Workspace',
    title: 'Allowed Project Scan Roots',
    description: 'Directory allowlist enforced before filesystem scanning and code indexing.',
    defaultValue: ['~/workspace', '~/projects'],
    type: 'string[]',
  },
  {
    key: 'workspace.strictScanRoots',
    category: 'Workspace',
    title: 'Enforce Scan Root Confinement',
    description: 'Block directory traversal or symlink escapes outside allowed scan roots.',
    defaultValue: true,
    type: 'boolean',
  },
  // Knowledge
  {
    key: 'knowledge.vaultFolder',
    category: 'Knowledge',
    title: 'Knowledge Vault Folder',
    description: 'Directory monitored for Markdown, PDF, DOCX, CSV, and TXT ingestion.',
    defaultValue: '~/cortex-vault',
    type: 'string',
  },
  {
    key: 'knowledge.chunkSize',
    category: 'Knowledge',
    title: 'Document Chunk Size (characters)',
    description: 'Target character window when splitting uploaded documents for indexing.',
    defaultValue: 900,
    type: 'number',
  },
  {
    key: 'knowledge.autoCompileWiki',
    category: 'Knowledge',
    title: 'Auto-Compile LLM Wiki',
    description: 'Automatically synthesize structured Wiki pages when new notes are ingested.',
    defaultValue: true,
    type: 'boolean',
  },
  // Memory
  {
    key: 'memory.retentionDays',
    category: 'Memory',
    title: 'Episodic Memory Retention (Days)',
    description: 'Number of days to retain conversation and agent working memory before compaction.',
    defaultValue: 90,
    type: 'number',
  },
  {
    key: 'memory.dedupWindowHours',
    category: 'Memory',
    title: 'Deduplication Window (Hours)',
    description: 'Prevent duplicate captures from creating redundant Second Brain entries.',
    defaultValue: 24,
    type: 'number',
  },
  // Tools
  {
    key: 'tools.defaultShellPolicy',
    category: 'Tools',
    title: 'Default Agent Shell Policy',
    description: 'Control whether agents must ask approval before executing shell commands.',
    defaultValue: 'ask',
    type: 'select',
    options: ['deny', 'ask', 'allow'],
  },
  {
    key: 'tools.requirePlanApproval',
    category: 'Tools',
    title: 'Require Plan Approval for New Agents',
    description: 'Pause autonomous runs in awaiting_plan until reviewed by an operator.',
    defaultValue: true,
    type: 'boolean',
  },
  // MCP Servers
  {
    key: 'mcp.serverEnabled',
    category: 'MCP Servers',
    title: 'Expose CORTEX MCP Bridge',
    description: 'Allow external desktop clients (Claude Desktop, Cursor, VS Code) to query Brain tools.',
    defaultValue: true,
    type: 'boolean',
  },
  {
    key: 'mcp.requireAuthForHttp',
    category: 'MCP Servers',
    title: 'Require Auth on Remote HTTP/SSE MCP Servers',
    description: 'Enforce bearer or header authentication for non-stdio MCP server connections.',
    defaultValue: true,
    type: 'boolean',
  },
  // Security
  {
    key: 'security.redactSecretsOnIngest',
    category: 'Security',
    title: 'Redact Secrets Before Ingestion & Prompts',
    description: 'Automatically mask API keys, private keys, and cloud tokens before model or vault writes.',
    defaultValue: true,
    type: 'boolean',
  },
  {
    key: 'security.auditAllVaultAccess',
    category: 'Security',
    title: 'Audit Credential Vault Operations',
    description: 'Record immutable audit entries for every secret write, rotation, or test.',
    defaultValue: true,
    type: 'boolean',
  },
  {
    key: 'security.rbacDefaultRole',
    category: 'Security',
    title: 'Default New Member Role',
    description: 'Role assigned to newly provisioned workspace collaborators.',
    defaultValue: 'editor',
    type: 'select',
    options: ['owner', 'editor', 'viewer'],
  },
  // Integrations
  {
    key: 'integrations.syncOnStartup',
    category: 'Integrations',
    title: 'Sync Enabled Provider Models on Boot',
    description: 'Refresh model capabilities and context windows automatically when the harness boots.',
    defaultValue: false,
    type: 'boolean',
  },
  // Advanced
  {
    key: 'advanced.telemetryLogging',
    category: 'Advanced',
    title: 'Verbose Diagnostic Logging',
    description: 'Emit additional non-secret runtime diagnostics for troubleshooting.',
    defaultValue: false,
    type: 'boolean',
  },
  {
    key: 'advanced.maxAgentDepth',
    category: 'Advanced',
    title: 'Maximum Sub-Agent Delegation Depth',
    description: 'Hard ceiling on nested agent spawning during autonomous runs.',
    defaultValue: 3,
    type: 'number',
  },
];

export async function ensureSettingsSeeded(): Promise<void> {
  for (const s of DEFAULT_SETTINGS) {
    const existing = await db.settingItem.findUnique({ where: { key: s.key } });
    if (!existing) {
      await db.settingItem.create({
        data: {
          key: s.key,
          category: s.category,
          title: s.title,
          description: s.description,
          valueJson: JSON.stringify(s.defaultValue),
          defaultValueJson: JSON.stringify(s.defaultValue),
          type: s.type,
          optionsJson: JSON.stringify(s.options ?? []),
          visible: true,
          searchable: true,
        },
      });
    }
  }
}

export async function listSettings(opts?: {
  category?: string;
  query?: string;
}): Promise<EnterpriseSetting[]> {
  await ensureSettingsSeeded();
  const rows = await db.settingItem.findMany({
    where: { visible: true },
    orderBy: [{ category: 'asc' }, { title: 'asc' }],
  });

  const q = opts?.query?.trim().toLowerCase() ?? '';
  const cat = opts?.category && opts.category !== 'All' ? opts.category : null;

  return rows
    .map((r) => ({
      id: r.id,
      key: r.key,
      category: r.category as SettingCategory,
      title: r.title,
      description: r.description,
      value: JSON.parse(r.valueJson) as unknown,
      defaultValue: JSON.parse(r.defaultValueJson) as unknown,
      type: r.type as EnterpriseSetting['type'],
      options: JSON.parse(r.optionsJson) as string[],
      visible: r.visible,
      searchable: r.searchable,
      updatedAt: r.updatedAt.toISOString(),
    }))
    .filter((item) => {
      if (cat && item.category !== cat) return false;
      if (q) {
        if (!item.searchable) return false;
        const hay = `${item.title} ${item.description} ${item.key} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export async function updateSettingValue(
  key: string,
  value: unknown,
  actorId?: string | null
): Promise<EnterpriseSetting> {
  await ensureSettingsSeeded();
  const existing = await db.settingItem.findUnique({ where: { key } });
  if (!existing) throw new Error(`Setting not found: ${key}`);

  const updated = await db.settingItem.update({
    where: { key },
    data: { valueJson: JSON.stringify(value) },
  });

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'setting.updated',
    entityType: 'setting',
    entityId: key,
    details: { category: existing.category },
  });

  return {
    id: updated.id,
    key: updated.key,
    category: updated.category as SettingCategory,
    title: updated.title,
    description: updated.description,
    value: JSON.parse(updated.valueJson) as unknown,
    defaultValue: JSON.parse(updated.defaultValueJson) as unknown,
    type: updated.type as EnterpriseSetting['type'],
    options: JSON.parse(updated.optionsJson) as string[],
    visible: updated.visible,
    searchable: updated.searchable,
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export interface EnvMigrationItem {
  envVar: string;
  targetType: 'provider_secret' | 'provider_url' | 'setting';
  targetLabel: string;
  status: 'migrated' | 'detected' | 'already_configured';
}

export interface EnvMigrationReport {
  migratedAt: string | null;
  acknowledged: boolean;
  items: EnvMigrationItem[];
}

const MIGRATION_REPORT_KEY = 'env_migration_report_v1';

const ENV_PROVIDER_KEY_MAP: Array<{ envVar: string; slug: string; label: string }> = [
  { envVar: 'OPENAI_API_KEY', slug: 'openai', label: 'OpenAI' },
  { envVar: 'ANTHROPIC_API_KEY', slug: 'anthropic', label: 'Anthropic' },
  { envVar: 'GEMINI_API_KEY', slug: 'gemini', label: 'Google Gemini' },
  { envVar: 'OPENROUTER_API_KEY', slug: 'openrouter', label: 'OpenRouter' },
  { envVar: 'GROQ_API_KEY', slug: 'groq', label: 'Groq' },
  { envVar: 'DEEPSEEK_API_KEY', slug: 'deepseek', label: 'DeepSeek' },
  { envVar: 'TOGETHER_API_KEY', slug: 'together', label: 'Together AI' },
  { envVar: 'AZURE_OPENAI_API_KEY', slug: 'azure-openai', label: 'Azure OpenAI' },
];

export async function runEnvToSettingsMigration(force = false): Promise<EnvMigrationReport> {
  await ensureProvidersSeeded();
  await ensureSettingsSeeded();

  const existingRaw = await getSetting(MIGRATION_REPORT_KEY);
  if (existingRaw && !force) {
    try {
      return JSON.parse(existingRaw) as EnvMigrationReport;
    } catch {
      // re-run if malformed
    }
  }

  const items: EnvMigrationItem[] = [];

  for (const entry of ENV_PROVIDER_KEY_MAP) {
    const val = process.env[entry.envVar]?.trim();
    if (!val) continue;
    const provider = await db.provider.findUnique({
      where: { slug: entry.slug },
      include: { secret: true },
    });
    if (!provider) continue;

    if (!provider.secret) {
      await storeProviderSecret(provider.id, provider.slug, val, 'env-migration');
      await db.provider.update({
        where: { id: provider.id },
        data: { enabled: true, status: 'connected' },
      });
      items.push({
        envVar: entry.envVar,
        targetType: 'provider_secret',
        targetLabel: entry.label,
        status: 'migrated',
      });
    } else {
      items.push({
        envVar: entry.envVar,
        targetType: 'provider_secret',
        targetLabel: entry.label,
        status: 'already_configured',
      });
    }
  }

  const ollamaUrl = (process.env.OLLAMA_URL || process.env.CORTEX_OLLAMA_URL)?.trim();
  if (ollamaUrl) {
    await db.provider.updateMany({
      where: { slug: 'ollama' },
      data: { baseUrl: ollamaUrl.replace(/\/v1$/, '') },
    });
    items.push({
      envVar: process.env.OLLAMA_URL ? 'OLLAMA_URL' : 'CORTEX_OLLAMA_URL',
      targetType: 'provider_url',
      targetLabel: 'Ollama',
      status: 'migrated',
    });
  }

  const scanRoots = process.env.BRAIN_SCAN_ROOTS?.trim();
  if (scanRoots) {
    const roots = scanRoots
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (roots.length > 0) {
      await db.settingItem.updateMany({
        where: { key: 'workspace.allowedScanRoots' },
        data: { valueJson: JSON.stringify(roots) },
      });
      items.push({
        envVar: 'BRAIN_SCAN_ROOTS',
        targetType: 'setting',
        targetLabel: 'Workspace Scan Roots',
        status: 'migrated',
      });
    }
  }

  const report: EnvMigrationReport = {
    migratedAt: items.length > 0 ? new Date().toISOString() : null,
    acknowledged: items.length === 0,
    items,
  };

  await upsertSetting(MIGRATION_REPORT_KEY, JSON.stringify(report));
  if (items.length > 0) {
    await recordAuditEvent({
      actorType: 'system',
      eventType: 'env.migrated_to_settings',
      entityType: 'settings',
      entityId: 'env-migration',
      details: { count: items.length, targets: items.map((i) => i.targetLabel) },
    });
  }

  return report;
}

export async function acknowledgeEnvMigration(): Promise<EnvMigrationReport> {
  const report = await runEnvToSettingsMigration(false);
  const next = { ...report, acknowledged: true };
  await upsertSetting(MIGRATION_REPORT_KEY, JSON.stringify(next));
  return next;
}
