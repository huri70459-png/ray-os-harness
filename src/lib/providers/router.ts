// Blueprint step 2: provider router.
// Covers the OpenAI-compatible adapter (Ollama, LM Studio, OpenRouter,
// DeepSeek and others) plus a native z-ai transport used by this sandbox.
// No API keys are stored here — only env var NAMES.

export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
export type ChatResult = { text: string; tokensIn: number; tokensOut: number; costUsd: number; model: string };
export type TaskType = 'plan' | 'act' | 'judge' | 'summarize';
export type Privacy = 'local-only' | 'any';

export type ProviderConfig = {
  id: string;
  baseUrl?: string; // for transport "openai"
  transport: 'openai' | 'zai';
  apiKeyEnv?: string; // env var NAME, never the key itself
  local: boolean;
  models: {
    name: string;
    inPerMTok: number;
    outPerMTok: number;
    tasks: TaskType[];
    ctx: number;
  }[];
};

export type RouteRequest = {
  task: TaskType;
  privacy: Privacy;
  preferred?: { provider: string; model: string };
  fallbacks?: { provider: string; model: string }[];
  maxCostUsd?: number;
};

const estimateTokens = (s: string) => Math.ceil(s.length / 4);

export class ProviderRouter {
  constructor(
    private providers: ProviderConfig[],
    private timeoutMs = 60_000,
    private zaiChat?: (messages: Msg[]) => Promise<{ text: string; tokensIn?: number; tokensOut?: number }>
  ) {}

  /** Ordered candidate list: preferred, fallbacks, then cheapest fit for the task. */
  candidates(req: RouteRequest) {
    const out: { p: ProviderConfig; model: string }[] = [];
    const add = (pid: string, model: string) => {
      const p = this.providers.find((x) => x.id === pid);
      if (!p || !p.models.some((m) => m.name === model)) return;
      if (req.privacy === 'local-only' && !p.local) return;
      if (!out.some((o) => o.p.id === pid && o.model === model)) out.push({ p, model });
    };
    if (req.preferred) add(req.preferred.provider, req.preferred.model);
    for (const f of req.fallbacks ?? []) add(f.provider, f.model);
    const rest = this.providers
      .flatMap((p) => p.models.filter((m) => m.tasks.includes(req.task)).map((m) => ({ p, m })))
      .sort((a, b) => a.m.inPerMTok + a.m.outPerMTok - (b.m.inPerMTok + b.m.outPerMTok));
    for (const r of rest) add(r.p.id, r.m.name);
    return out;
  }

  async chat(req: RouteRequest, messages: Msg[], opts: { json?: boolean } = {}): Promise<ChatResult> {
    const errors: string[] = [];
    for (const { p, model } of this.candidates(req)) {
      try {
        return await this.call(p, model, messages, opts);
      } catch (e) {
        errors.push(`${p.id}/${model}: ${(e as Error).message}`);
      }
    }
    throw new Error(`All providers failed or none allowed: ${errors.join(' | ') || 'no candidates'}`);
  }

  private async call(
    p: ProviderConfig,
    model: string,
    messages: Msg[],
    opts: { json?: boolean }
  ): Promise<ChatResult> {
    const t0 = Date.now();
    let text = '';
    let tokensIn = 0;
    let tokensOut = 0;

    if (p.transport === 'zai') {
      if (!this.zaiChat) throw new Error('zai transport not wired');
      const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
      const r = await this.zaiChat(messages);
      text = r.text;
      tokensIn = r.tokensIn ?? estimateTokens(String(promptChars));
      tokensOut = r.tokensOut ?? estimateTokens(text);
    } else {
      const key = p.apiKeyEnv ? process.env[p.apiKeyEnv] : undefined;
      if (p.apiKeyEnv && !key) throw new Error(`missing env ${p.apiKeyEnv}`);
      if (!p.baseUrl) throw new Error('missing baseUrl');
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${p.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          signal: ctl.signal,
          headers: {
            'content-type': 'application/json',
            ...(key ? { authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        text = j.choices?.[0]?.message?.content ?? '';
        tokensIn = j.usage?.prompt_tokens ?? estimateTokens(messages.reduce((n, m) => n + m.content.length, 0) + '');
        tokensOut = j.usage?.completion_tokens ?? estimateTokens(text);
      } finally {
        clearTimeout(t);
      }
    }

    void t0;
    const m = p.models.find((x) => x.name === model)!;
    const costUsd = (tokensIn * m.inPerMTok + tokensOut * m.outPerMTok) / 1e6;
    return { text, tokensIn, tokensOut, costUsd, model: `${p.id}/${model}` };
  }
}
