// Enterprise Provider Registry & Discovery System.
// Implements the full AIProvider contract across 10 cloud and local providers:
// OpenAI, Anthropic, Gemini, OpenRouter, Azure OpenAI, Ollama, LM Studio, Groq, DeepSeek, Together.

import { db, recordAuditEvent } from '@/lib/db';
import { readProviderSecret } from './vault';

export type ModelCapability = 'vision' | 'reasoning' | 'streaming' | 'tool_use' | 'embeddings';

export interface DiscoveredModel {
  modelId: string;
  displayName: string;
  contextWindow: number;
  capabilities: ModelCapability[];
  inputCostPer1M: number;
  outputCostPer1M: number;
}

export interface ProviderChatInput {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
}

export interface ProviderChatOutput {
  text: string;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
}

export interface ProviderHealthResult {
  ok: boolean;
  status: 'connected' | 'disconnected' | 'error' | 'unconfigured';
  latencyMs: number;
  error?: string;
}

export interface AIProvider {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly category: 'cloud' | 'local' | 'gateway';
  readonly defaultBaseUrl: string;
  readonly requiresApiKey: boolean;

  connect(): Promise<ProviderHealthResult>;
  disconnect(): Promise<void>;
  chat(input: ProviderChatInput): Promise<ProviderChatOutput>;
  stream(input: ProviderChatInput): Promise<ReadableStream<Uint8Array>>;
  embeddings(texts: string[], model?: string): Promise<number[][]>;
  imageGeneration(prompt: string): Promise<{ url?: string; b64?: string }>;
  transcription(audioBytes: Uint8Array, mimeType?: string): Promise<{ text: string }>;
  listModels(): Promise<DiscoveredModel[]>;
  validate(): Promise<{ valid: boolean; error?: string }>;
  health(): Promise<ProviderHealthResult>;
}

export interface ProviderBlueprint {
  slug: string;
  name: string;
  description: string;
  category: 'cloud' | 'local' | 'gateway';
  defaultBaseUrl: string;
  defaultModel: string;
  requiresApiKey: boolean;
  seedModels: DiscoveredModel[];
}

export const PROVIDER_BLUEPRINTS: ProviderBlueprint[] = [
  {
    slug: 'openai',
    name: 'OpenAI',
    description: 'Frontier reasoning, multimodal GPT models, and text embeddings.',
    category: 'cloud',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'gpt-4o', displayName: 'GPT-4o', contextWindow: 128000, capabilities: ['vision', 'streaming', 'tool_use'], inputCostPer1M: 2.5, outputCostPer1M: 10 },
      { modelId: 'gpt-4.1', displayName: 'GPT-4.1', contextWindow: 1000000, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 2.0, outputCostPer1M: 8.0 },
      { modelId: 'o3-mini', displayName: 'o3-mini', contextWindow: 200000, capabilities: ['reasoning', 'streaming', 'tool_use'], inputCostPer1M: 1.1, outputCostPer1M: 4.4 },
      { modelId: 'text-embedding-3-small', displayName: 'Text Embedding 3 Small', contextWindow: 8191, capabilities: ['embeddings'], inputCostPer1M: 0.02, outputCostPer1M: 0 },
    ],
  },
  {
    slug: 'anthropic',
    name: 'Anthropic',
    description: 'Claude models engineered for agentic coding, long-horizon plans, and tool use.',
    category: 'cloud',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4', contextWindow: 200000, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 3.0, outputCostPer1M: 15.0 },
      { modelId: 'claude-opus-4-20250514', displayName: 'Claude Opus 4', contextWindow: 200000, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 15.0, outputCostPer1M: 75.0 },
      { modelId: 'claude-3-5-haiku-latest', displayName: 'Claude 3.5 Haiku', contextWindow: 200000, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0.8, outputCostPer1M: 4.0 },
    ],
  },
  {
    slug: 'gemini',
    name: 'Google Gemini',
    description: 'High-context multimodal Gemini models with fast native tool calling.',
    category: 'cloud',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-flash',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', contextWindow: 1048576, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 0.15, outputCostPer1M: 0.6 },
      { modelId: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', contextWindow: 2097152, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 1.25, outputCostPer1M: 10.0 },
      { modelId: 'text-embedding-004', displayName: 'Gemini Embedding 004', contextWindow: 2048, capabilities: ['embeddings'], inputCostPer1M: 0.01, outputCostPer1M: 0 },
    ],
  },
  {
    slug: 'openrouter',
    name: 'OpenRouter',
    description: 'Unified multi-model gateway routing across OpenAI, Anthropic, DeepSeek, Qwen, and Llama.',
    category: 'gateway',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-r1',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'deepseek/deepseek-r1', displayName: 'DeepSeek R1', contextWindow: 128000, capabilities: ['reasoning', 'streaming'], inputCostPer1M: 0.55, outputCostPer1M: 2.19 },
      { modelId: 'qwen/qwen3-235b-a22b', displayName: 'Qwen 3 235B', contextWindow: 131072, capabilities: ['reasoning', 'streaming', 'tool_use'], inputCostPer1M: 0.4, outputCostPer1M: 1.6 },
      { modelId: 'mistralai/mistral-large', displayName: 'Mistral Large', contextWindow: 128000, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 2.0, outputCostPer1M: 6.0 },
    ],
  },
  {
    slug: 'azure-openai',
    name: 'Azure OpenAI',
    description: 'Enterprise VNet-compliant Azure OpenAI deployments with data residency controls.',
    category: 'cloud',
    defaultBaseUrl: 'https://your-resource.openai.azure.com/openai/v1',
    defaultModel: 'gpt-4o',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'gpt-4o', displayName: 'Azure GPT-4o', contextWindow: 128000, capabilities: ['vision', 'streaming', 'tool_use'], inputCostPer1M: 2.5, outputCostPer1M: 10.0 },
      { modelId: 'gpt-4.1', displayName: 'Azure GPT-4.1', contextWindow: 1000000, capabilities: ['vision', 'reasoning', 'streaming', 'tool_use'], inputCostPer1M: 2.0, outputCostPer1M: 8.0 },
    ],
  },
  {
    slug: 'ollama',
    name: 'Ollama',
    description: 'Local open-weight inference engine for private air-gapped workflows.',
    category: 'local',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'llama3.1',
    requiresApiKey: false,
    seedModels: [
      { modelId: 'llama3.1', displayName: 'Llama 3.1 8B', contextWindow: 128000, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0, outputCostPer1M: 0 },
      { modelId: 'qwen2.5-coder:14b', displayName: 'Qwen 2.5 Coder 14B', contextWindow: 32768, capabilities: ['reasoning', 'streaming'], inputCostPer1M: 0, outputCostPer1M: 0 },
      { modelId: 'nomic-embed-text', displayName: 'Nomic Embed Text', contextWindow: 8192, capabilities: ['embeddings'], inputCostPer1M: 0, outputCostPer1M: 0 },
    ],
  },
  {
    slug: 'lmstudio',
    name: 'LM Studio',
    description: 'Local OpenAI-compatible desktop server for GGUF & MLX models.',
    category: 'local',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    requiresApiKey: false,
    seedModels: [
      { modelId: 'local-model', displayName: 'LM Studio Active Model', contextWindow: 32768, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0, outputCostPer1M: 0 },
    ],
  },
  {
    slug: 'groq',
    name: 'Groq',
    description: 'Ultra-low-latency LPU inference for Llama and Qwen models.',
    category: 'cloud',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'llama-3.3-70b-versatile', displayName: 'Llama 3.3 70B Versatile', contextWindow: 128000, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0.59, outputCostPer1M: 0.79 },
      { modelId: 'qwen-qwq-32b', displayName: 'Qwen QwQ 32B', contextWindow: 131072, capabilities: ['reasoning', 'streaming'], inputCostPer1M: 0.29, outputCostPer1M: 0.39 },
    ],
  },
  {
    slug: 'deepseek',
    name: 'DeepSeek',
    description: 'High-efficiency reasoning and coding models (DeepSeek R1 & V3).',
    category: 'cloud',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-reasoner',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'deepseek-reasoner', displayName: 'DeepSeek R1', contextWindow: 64000, capabilities: ['reasoning', 'streaming'], inputCostPer1M: 0.55, outputCostPer1M: 2.19 },
      { modelId: 'deepseek-chat', displayName: 'DeepSeek V3', contextWindow: 64000, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0.27, outputCostPer1M: 1.1 },
    ],
  },
  {
    slug: 'together',
    name: 'Together AI',
    description: 'Enterprise open-source model hosting for Llama, Qwen, and Mistral.',
    category: 'cloud',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    requiresApiKey: true,
    seedModels: [
      { modelId: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', displayName: 'Llama 3.3 70B Turbo', contextWindow: 131072, capabilities: ['streaming', 'tool_use'], inputCostPer1M: 0.88, outputCostPer1M: 0.88 },
    ],
  },
];

export function validateProviderBaseUrl(rawUrl: string, category: 'cloud' | 'local' | 'gateway'): { ok: boolean; normalized?: string; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid base URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Base URL must use http:// or https://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host.startsWith('169.254.') || host === '0.0.0.0') {
    return { ok: false, error: 'Metadata and wildcard host addresses are blocked.' };
  }
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const isPrivateIp =
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  if (category !== 'local' && (isLoopback || isPrivateIp)) {
    return { ok: false, error: 'Cloud and gateway provider URLs cannot target loopback or private network addresses.' };
  }
  return { ok: true, normalized: parsed.toString().replace(/\/+$/, '') };
}

function inferCapabilities(modelId: string): ModelCapability[] {
  const id = modelId.toLowerCase();
  const caps: ModelCapability[] = [];
  if (id.includes('embed')) {
    caps.push('embeddings');
    return caps;
  }
  caps.push('streaming');
  if (id.includes('gpt-4') || id.includes('claude') || id.includes('gemini') || id.includes('vision') || id.includes('vl')) {
    caps.push('vision');
  }
  if (id.includes('o1') || id.includes('o3') || id.includes('r1') || id.includes('reason') || id.includes('qwq') || id.includes('2.5') || id.includes('claude-sonnet-4') || id.includes('claude-opus-4')) {
    caps.push('reasoning');
  }
  if (!id.includes('reasoner') && !id.includes('o1-mini')) {
    caps.push('tool_use');
  }
  return caps;
}

abstract class BaseHTTPProvider implements AIProvider {
  abstract readonly slug: string;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly category: 'cloud' | 'local' | 'gateway';
  abstract readonly defaultBaseUrl: string;
  abstract readonly requiresApiKey: boolean;

  constructor(
    protected readonly dbProviderId: string,
    protected readonly baseUrl: string,
    protected readonly apiKey: string | null,
    protected readonly defaultModel: string,
    protected readonly seedModels: DiscoveredModel[]
  ) {}

  async connect(): Promise<ProviderHealthResult> {
    return this.health();
  }

  async disconnect(): Promise<void> {
    await db.provider.update({
      where: { id: this.dbProviderId },
      data: { enabled: false, status: 'disconnected' },
    });
  }

  async validate(): Promise<{ valid: boolean; error?: string }> {
    const check = validateProviderBaseUrl(this.baseUrl, this.category);
    if (!check.ok) return { valid: false, error: check.error };
    if (this.requiresApiKey && !this.apiKey) {
      return { valid: false, error: `${this.name} requires an API key in Credential Vault.` };
    }
    return { valid: true };
  }

  async health(): Promise<ProviderHealthResult> {
    const v = await this.validate();
    if (!v.valid) {
      return { ok: false, status: 'unconfigured', latencyMs: 0, error: v.error };
    }
    const t0 = Date.now();
    try {
      const models = await this.probeLiveModels();
      const latencyMs = Date.now() - t0;
      void models;
      return { ok: true, status: 'connected', latencyMs };
    } catch (err) {
      return {
        ok: false,
        status: 'error',
        latencyMs: Date.now() - t0,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  protected async probeLiveModels(): Promise<DiscoveredModel[]> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        signal: ctl.signal,
        headers: this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {},
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${txt ? `: ${txt.slice(0, 120)}` : ''}`);
      }
      const json = (await res.json()) as { data?: Array<{ id: string; context_length?: number }> };
      const rows = Array.isArray(json.data) ? json.data : [];
      if (rows.length === 0) return this.seedModels;
      return rows.slice(0, 40).map((m) => ({
        modelId: m.id,
        displayName: m.id,
        contextWindow: m.context_length ?? 128000,
        capabilities: inferCapabilities(m.id),
        inputCostPer1M: 0,
        outputCostPer1M: 0,
      }));
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<DiscoveredModel[]> {
    const v = await this.validate();
    if (!v.valid) return this.seedModels;
    try {
      const live = await this.probeLiveModels();
      return live.length > 0 ? live : this.seedModels;
    } catch {
      return this.seedModels;
    }
  }

  async chat(input: ProviderChatInput): Promise<ProviderChatOutput> {
    const v = await this.validate();
    if (!v.valid) throw new Error(v.error);
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: input.model || this.defaultModel,
        messages: input.messages,
        temperature: input.temperature ?? 0.3,
        max_tokens: input.maxTokens ?? 4096,
      }),
    });
    if (!res.ok) throw new Error(`${this.name} HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      model: input.model || this.defaultModel,
      tokensIn: data.usage?.prompt_tokens,
      tokensOut: data.usage?.completion_tokens,
    };
  }

  async stream(input: ProviderChatInput): Promise<ReadableStream<Uint8Array>> {
    const out = await this.chat(input);
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(out.text));
        controller.close();
      },
    });
  }

  async embeddings(texts: string[], model?: string): Promise<number[][]> {
    const v = await this.validate();
    if (!v.valid) throw new Error(v.error);
    const res = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: model || 'text-embedding-3-small',
        input: texts,
      }),
    });
    if (!res.ok) throw new Error(`${this.name} embeddings HTTP ${res.status}`);
    const json = (await res.json()) as { data?: Array<{ embedding: number[] }> };
    return (json.data ?? []).map((d) => d.embedding);
  }

  async imageGeneration(_prompt: string): Promise<{ url?: string; b64?: string }> {
    throw new Error(`${this.name} image generation adapter requires a configured image model.`);
  }

  async transcription(_audioBytes: Uint8Array, _mimeType?: string): Promise<{ text: string }> {
    throw new Error(`${this.name} audio transcription adapter requires a configured speech model.`);
  }
}

export class OpenAIProvider extends BaseHTTPProvider {
  readonly slug = 'openai';
  readonly name = 'OpenAI';
  readonly description = 'Frontier reasoning, multimodal GPT models, and text embeddings.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://api.openai.com/v1';
  readonly requiresApiKey = true;
}

export class AnthropicProvider extends BaseHTTPProvider {
  readonly slug = 'anthropic';
  readonly name = 'Anthropic';
  readonly description = 'Claude models engineered for agentic coding, long-horizon plans, and tool use.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://api.anthropic.com';
  readonly requiresApiKey = true;

  protected override async probeLiveModels(): Promise<DiscoveredModel[]> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const res = await fetch(`${this.baseUrl}/v1/models`, {
        method: 'GET',
        signal: ctl.signal,
        headers: {
          'x-api-key': this.apiKey ?? '',
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
      const rows = Array.isArray(json.data) ? json.data : [];
      if (rows.length === 0) return this.seedModels;
      return rows.map((m) => ({
        modelId: m.id,
        displayName: m.display_name || m.id,
        contextWindow: 200000,
        capabilities: inferCapabilities(m.id),
        inputCostPer1M: 3.0,
        outputCostPer1M: 15.0,
      }));
    } finally {
      clearTimeout(timer);
    }
  }

  override async chat(input: ProviderChatInput): Promise<ProviderChatOutput> {
    const v = await this.validate();
    if (!v.valid) throw new Error(v.error);
    const system = input.messages.find((m) => m.role === 'system')?.content;
    const rest = input.messages.filter((m) => m.role !== 'system');
    const res = await fetch(`${this.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: input.model || this.defaultModel,
        max_tokens: input.maxTokens ?? 4096,
        ...(system ? { system } : {}),
        messages: rest.map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = (await res.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    return {
      text: data.content?.map((c) => c.text ?? '').join('') ?? '',
      model: input.model || this.defaultModel,
      tokensIn: data.usage?.input_tokens,
      tokensOut: data.usage?.output_tokens,
    };
  }
}

export class GeminiProvider extends BaseHTTPProvider {
  readonly slug = 'gemini';
  readonly name = 'Google Gemini';
  readonly description = 'High-context multimodal Gemini models with fast native tool calling.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://generativelanguage.googleapis.com';
  readonly requiresApiKey = true;

  protected override async probeLiveModels(): Promise<DiscoveredModel[]> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const res = await fetch(`${this.baseUrl}/v1beta/models?key=${encodeURIComponent(this.apiKey ?? '')}`, {
        method: 'GET',
        signal: ctl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        models?: Array<{ name: string; displayName?: string; inputTokenLimit?: number }>;
      };
      const rows = Array.isArray(json.models) ? json.models : [];
      if (rows.length === 0) return this.seedModels;
      return rows.slice(0, 30).map((m) => {
        const modelId = m.name.replace(/^models\//, '');
        return {
          modelId,
          displayName: m.displayName || modelId,
          contextWindow: m.inputTokenLimit ?? 1048576,
          capabilities: inferCapabilities(modelId),
          inputCostPer1M: 0.15,
          outputCostPer1M: 0.6,
        };
      });
    } finally {
      clearTimeout(timer);
    }
  }

  override async chat(input: ProviderChatInput): Promise<ProviderChatOutput> {
    const v = await this.validate();
    if (!v.valid) throw new Error(v.error);
    const modelId = input.model || this.defaultModel;
    const system = input.messages.find((m) => m.role === 'system')?.content;
    const rest = input.messages.filter((m) => m.role !== 'system');
    const res = await fetch(
      `${this.baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(this.apiKey ?? '')}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents: rest.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return {
      text: data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '',
      model: modelId,
    };
  }
}

export class OpenRouterProvider extends BaseHTTPProvider {
  readonly slug = 'openrouter';
  readonly name = 'OpenRouter';
  readonly description = 'Unified multi-model gateway routing across OpenAI, Anthropic, DeepSeek, Qwen, and Llama.';
  readonly category = 'gateway' as const;
  readonly defaultBaseUrl = 'https://openrouter.ai/api/v1';
  readonly requiresApiKey = true;
}

export class AzureOpenAIProvider extends BaseHTTPProvider {
  readonly slug = 'azure-openai';
  readonly name = 'Azure OpenAI';
  readonly description = 'Enterprise VNet-compliant Azure OpenAI deployments with data residency controls.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://your-resource.openai.azure.com/openai/v1';
  readonly requiresApiKey = true;
}

export class OllamaProvider extends BaseHTTPProvider {
  readonly slug = 'ollama';
  readonly name = 'Ollama';
  readonly description = 'Local open-weight inference engine for private air-gapped workflows.';
  readonly category = 'local' as const;
  readonly defaultBaseUrl = 'http://127.0.0.1:11434';
  readonly requiresApiKey = false;

  protected override async probeLiveModels(): Promise<DiscoveredModel[]> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3500);
    try {
      const root = this.baseUrl.replace(/\/v1$/, '');
      const res = await fetch(`${root}/api/tags`, { method: 'GET', signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      const rows = Array.isArray(json.models) ? json.models : [];
      if (rows.length === 0) return this.seedModels;
      return rows.map((m) => ({
        modelId: m.name,
        displayName: m.name,
        contextWindow: 32768,
        capabilities: inferCapabilities(m.name),
        inputCostPer1M: 0,
        outputCostPer1M: 0,
      }));
    } finally {
      clearTimeout(timer);
    }
  }
}

export class LMStudioProvider extends BaseHTTPProvider {
  readonly slug = 'lmstudio';
  readonly name = 'LM Studio';
  readonly description = 'Local OpenAI-compatible desktop server for GGUF & MLX models.';
  readonly category = 'local' as const;
  readonly defaultBaseUrl = 'http://127.0.0.1:1234/v1';
  readonly requiresApiKey = false;
}

export class GroqProvider extends BaseHTTPProvider {
  readonly slug = 'groq';
  readonly name = 'Groq';
  readonly description = 'Ultra-low-latency LPU inference for Llama and Qwen models.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://api.groq.com/openai/v1';
  readonly requiresApiKey = true;
}

export class DeepSeekProvider extends BaseHTTPProvider {
  readonly slug = 'deepseek';
  readonly name = 'DeepSeek';
  readonly description = 'High-efficiency reasoning and coding models (DeepSeek R1 & V3).';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://api.deepseek.com/v1';
  readonly requiresApiKey = true;
}

export class TogetherProvider extends BaseHTTPProvider {
  readonly slug = 'together';
  readonly name = 'Together AI';
  readonly description = 'Enterprise open-source model hosting for Llama, Qwen, and Mistral.';
  readonly category = 'cloud' as const;
  readonly defaultBaseUrl = 'https://api.together.xyz/v1';
  readonly requiresApiKey = true;
}

export async function ensureProvidersSeeded(): Promise<void> {
  for (const bp of PROVIDER_BLUEPRINTS) {
    const existing = await db.provider.findUnique({ where: { slug: bp.slug } });
    let providerId = existing?.id;
    if (!existing) {
      const created = await db.provider.create({
        data: {
          slug: bp.slug,
          name: bp.name,
          description: bp.description,
          category: bp.category,
          baseUrl: bp.defaultBaseUrl,
          defaultModel: bp.defaultModel,
          enabled: false,
          status: 'unconfigured',
        },
      });
      providerId = created.id;
    }
    if (providerId) {
      const modelCount = await db.modelEntry.count({ where: { providerId } });
      if (modelCount === 0) {
        for (const m of bp.seedModels) {
          await db.modelEntry.create({
            data: {
              providerId,
              modelId: m.modelId,
              displayName: m.displayName,
              contextWindow: m.contextWindow,
              capabilitiesJson: JSON.stringify(m.capabilities),
              inputCostPer1M: m.inputCostPer1M,
              outputCostPer1M: m.outputCostPer1M,
              isDefault: bp.slug === 'openai' && m.modelId === 'gpt-4o',
              isFavorite: m.modelId === bp.defaultModel,
            },
          });
        }
      }
    }
  }
}

export async function createProviderInstance(slug: string): Promise<AIProvider> {
  await ensureProvidersSeeded();
  const row = await db.provider.findUnique({ where: { slug } });
  if (!row) throw new Error(`Unknown provider: ${slug}`);
  const bp = PROVIDER_BLUEPRINTS.find((b) => b.slug === slug);
  const apiKey = await readProviderSecret(row.id);
  const seeds = bp?.seedModels ?? [];

  switch (slug) {
    case 'openai':
      return new OpenAIProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'anthropic':
      return new AnthropicProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'gemini':
      return new GeminiProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'openrouter':
      return new OpenRouterProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'azure-openai':
      return new AzureOpenAIProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'ollama':
      return new OllamaProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'lmstudio':
      return new LMStudioProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'groq':
      return new GroqProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'deepseek':
      return new DeepSeekProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    case 'together':
      return new TogetherProvider(row.id, row.baseUrl, apiKey, row.defaultModel, seeds);
    default:
      throw new Error(`Unsupported provider: ${slug}`);
  }
}

export async function testProviderConnection(slug: string, actorId?: string | null): Promise<ProviderHealthResult> {
  const row = await db.provider.findUnique({ where: { slug } });
  if (!row) throw new Error(`Unknown provider: ${slug}`);
  const instance = await createProviderInstance(slug);
  const health = await instance.health();

  await db.provider.update({
    where: { id: row.id },
    data: {
      status: health.status,
      lastCheckedAt: new Date(),
      lastLatencyMs: health.latencyMs,
      lastError: health.error ?? null,
      enabled: health.ok ? true : row.enabled,
    },
  });

  await db.connectionHealth.create({
    data: {
      providerId: row.id,
      status: health.status,
      latencyMs: health.latencyMs,
      error: health.error ?? null,
    },
  });

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'provider.health.checked',
    entityType: 'provider',
    entityId: slug,
    details: { status: health.status, latencyMs: health.latencyMs },
  });

  return health;
}
