// Blueprint step 2: build the router from config. No keys in this file, only
// env var names. The "zai" transport uses z-ai-web-dev-sdk when .z-ai-config
// exists, falling back cleanly to configured server keys or local offline mode.

import ZAI from 'z-ai-web-dev-sdk';
import { buildOfflineFallbackReply } from '@/lib/llm';
import { readAllSettings } from '@/lib/db';
import { ProviderRouter, type Msg, type ProviderConfig } from './router';

type ZaiClient = Awaited<ReturnType<typeof ZAI.create>>;

const globalForZai = globalThis as unknown as { __cortexZai?: ZaiClient | null };

async function getZai(): Promise<ZaiClient | null> {
  if (globalForZai.__cortexZai !== undefined) {
    return globalForZai.__cortexZai;
  }
  try {
    globalForZai.__cortexZai = await ZAI.create();
  } catch {
    globalForZai.__cortexZai = null;
  }
  return globalForZai.__cortexZai;
}

async function zaiChat(messages: Msg[]): Promise<{ text: string; tokensIn?: number; tokensOut?: number }> {
  const zai = await getZai();
  const system = messages.find((m) => m.role === 'system');
  const rest = messages.filter((m) => m !== system);

  if (zai) {
    const completion = await zai.chat.completions.create({
      messages: [
        ...(system ? [{ role: 'assistant' as const, content: system.content }] : []),
        ...rest.map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: m.content,
        })),
      ],
      thinking: { type: 'disabled' },
    });
    const text = completion.choices?.[0]?.message?.content ?? '';
    return {
      text,
      tokensIn: completion.usage?.prompt_tokens,
      tokensOut: completion.usage?.completion_tokens,
    };
  }

  const stored = await readAllSettings().catch(() => ({}) as Record<string, string>);
  const geminiKey = stored.gemini_api_key || process.env.GEMINI_API_KEY || '';
  if (geminiKey) {
    const base = (stored.gemini_base_url || process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const res = await fetch(
      `${base}/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system.content }] } } : {}),
          contents: rest.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        }),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (text) return { text };
    }
  }

  const lastUser = [...rest].reverse().find((m) => m.role === 'user')?.content ?? '';
  const systemText = `${system?.content ?? ''}\n${lastUser}`;
  return { text: buildOfflineFallbackReply(systemText, lastUser) };
}

export const PROVIDERS: ProviderConfig[] = [
  {
    id: 'zai',
    transport: 'zai',
    local: false,
    models: [
      {
        name: 'cortex-zai',
        inPerMTok: 0,
        outPerMTok: 0,
        ctx: 128_000,
        tasks: ['plan', 'act', 'judge', 'summarize'],
      },
    ],
  },
  {
    id: 'ollama',
    transport: 'openai',
    baseUrl: process.env.CORTEX_OLLAMA_URL ?? 'http://127.0.0.1:11434/v1',
    local: true,
    models: [
      {
        name: 'llama3.1',
        inPerMTok: 0,
        outPerMTok: 0,
        ctx: 128_000,
        tasks: ['plan', 'act', 'judge', 'summarize'],
      },
    ],
  },
  {
    id: 'openrouter',
    transport: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    local: false,
    models: [
      {
        name: 'deepseek/deepseek-chat',
        inPerMTok: 0.3,
        outPerMTok: 1.2,
        ctx: 64_000,
        tasks: ['plan', 'act', 'judge', 'summarize'],
      },
    ],
  },
];

/**
 * The runtime-wide router singleton. Exposed as a live binding so the
 * verification harness (scripts/verify-runtime.ts) can substitute a fake
 * router with scripted responses — production code always uses `router.chat`.
 */
export let router = new ProviderRouter(PROVIDERS, 60_000, zaiChat);

/** Test seam: swap the router singleton (live binding propagates to importers). */
export function setRouterForTests(r: ProviderRouter): void {
  router = r;
}
