// Server-side LLM adapter for CORTEX Harness.
// Uses z-ai-web-dev-sdk when .z-ai-config is present, falls back to
// server-side Gemini/OpenAI/Anthropic env or DB keys, and provides a clean
// offline local fallback when no external AI credentials are configured.

import ZAI from 'z-ai-web-dev-sdk';
import { readAllSettings } from '@/lib/db';

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

type ZaiClient = Awaited<ReturnType<typeof ZAI.create>>;

const globalForZai = globalThis as unknown as {
  __cortexZai?: ZaiClient | null;
};

export async function getLlmClient(): Promise<ZaiClient | null> {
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

/**
 * Maps any UI provider/model choice to the server-side execution backend
 * while preserving routing metadata for the Inspector and Run Log.
 */
export function resolveServerModel(requestedModelId?: string): {
  executionModel: 'zai-glm' | 'zai-glm-lite';
  routedVia: string;
} {
  if (requestedModelId === 'gemini-3.1-flash-lite') {
    return {
      executionModel: 'zai-glm-lite',
      routedVia: 'Direct · zai-glm-lite',
    };
  }
  if (!requestedModelId || requestedModelId === 'gemini-4-hydrogen') {
    return {
      executionModel: 'zai-glm',
      routedVia: 'Direct · zai-glm',
    };
  }
  return {
    executionModel: 'zai-glm',
    routedVia: `Provider Router (${requestedModelId} -> zai-glm)`,
  };
}

async function callConfiguredExternalLlm(
  system: string,
  messages: LlmMessage[]
): Promise<string | null> {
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
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({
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
      if (text) return text;
    }
  }

  const openaiKey = stored.openai_api_key || process.env.OPENAI_API_KEY || '';
  if (openaiKey) {
    const base = (stored.openai_base_url || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: system },
          ...messages,
        ],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content ?? '';
      if (text) return text;
    }
  }

  return null;
}

export function buildOfflineFallbackReply(system: string, userText: string): string {
  const sysLower = system.toLowerCase();
  if (sysLower.includes('cortex librarian agent')) {
    const firstLine = userText.split('\n').find((l) => l.trim() && !l.startsWith('Document Title') && !l.startsWith('Source Type') && !l.startsWith('Project Space') && !l.startsWith('Scope') && l.trim() !== 'Content:') || 'Captured Note';
    const titleHintMatch = userText.match(/Document Title Hint:\s*(.+)/);
    const title = (titleHintMatch?.[1] && titleHintMatch[1] !== 'Untitled Capture')
      ? titleHintMatch[1].trim()
      : firstLine.slice(0, 60);
    return JSON.stringify({
      title,
      folder: 'Notes',
      summary: `Offline Librarian ingestion completed for "${title}". Configure GEMINI_API_KEY or OPENAI_API_KEY in Settings or environment variables for full AI synthesis.`,
      tags: ['offline-mode', 'captured', 'cortex'],
      wikiCategory: 'Frameworks',
      wikiTopicTitle: title,
      wikiMarkdown: `## ${title}\n\nIngested in local offline mode.\n\n> Tip: Configure an LLM provider key in **Settings** or \`.env\` to enable AI summarization and entity extraction.`,
      entities: [
        {
          label: title.slice(0, 40),
          nodeType: 'Document',
          relation: 'RELATES_TO',
          summary: 'Captured into CORTEX Second Brain in local offline mode.',
        },
      ],
    });
  }

  if (sysLower.includes('"plansteps"') && sysLower.includes('"finaloutput"')) {
    const taskMatch = userText.match(/Task Objective:\s*(.+)/);
    const task = taskMatch?.[1]?.trim() || userText.slice(0, 120);
    return JSON.stringify({
      planSteps: [
        `Parsed task objective: ${task}`,
        'Verified agent tools and token budget constraints',
        'Executed deterministic local synthesis (offline mode)',
      ],
      toolCallsUsed: [],
      memoryNote: `Completed offline simulation for task: ${task.slice(0, 80)}`,
      finalOutput: `### Local Offline Execution\n\nTask: **${task}**\n\nNo external LLM backend (\`.z-ai-config\`, \`GEMINI_API_KEY\`, or \`OPENAI_API_KEY\`) is currently configured in this container, so the harness ran in local offline mode.`,
    });
  }

  if (sysLower.includes('plan mode') || userText.includes('PLAN MODE')) {
    return '1. Inspect task scope and available workspace tools.\n2. Gather relevant Second Brain context.\n3. Synthesize and verify the deliverable.';
  }

  if (sysLower.includes('reply with one json object per turn') || sysLower.includes('{"action":"final"')) {
    return JSON.stringify({
      action: 'final',
      result: 'Completed in local offline mode. Configure GEMINI_API_KEY or OPENAI_API_KEY in Settings or environment variables for live model reasoning.',
    });
  }

  return [
    '### CORTEX Local Offline Mode',
    '',
    `Received: **${userText.slice(0, 180)}**`,
    '',
    'No `.z-ai-config` or external LLM API key (`GEMINI_API_KEY` / `OPENAI_API_KEY`) is configured in this environment yet. You can add a key in **Settings** or set `GEMINI_API_KEY` in your environment to enable live model completions.',
  ].join('\n');
}

export async function runLlmCompletion(opts: {
  system: string;
  messages: LlmMessage[];
}): Promise<string> {
  const zai = await getLlmClient();
  if (zai) {
    const completion = await zai.chat.completions.create({
      messages: [
        { role: 'assistant', content: opts.system },
        ...opts.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      thinking: { type: 'disabled' },
    });
    return completion.choices[0]?.message?.content ?? '';
  }

  try {
    const { routeChatCompletion } = await import('@/lib/enterprise/router');
    const routed = await routeChatCompletion({
      messages: [
        { role: 'system', content: opts.system },
        ...opts.messages,
      ],
    });
    if (routed.text) return routed.text;
  } catch {
    // No enabled enterprise vault provider yet; fall through to env / offline fallback
  }

  const external = await callConfiguredExternalLlm(opts.system, opts.messages);
  if (external !== null) {
    return external;
  }

  const lastUser = [...opts.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  return buildOfflineFallbackReply(opts.system, lastUser);
}

/**
 * Tolerant JSON extractor for prompt-engineered structured outputs:
 * strips markdown fences and pulls the outermost JSON object.
 */
export function extractJson<T>(raw: string): T | null {
  if (!raw) return null;
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
