// Blueprint step 5 seam: server-side agent definitions.
// `loadRunnableAgent` loads by id and verifies the agent is approved.
//
// Definitions live server-side and are never accepted from the browser.
// Two sources, in priority order:
//   1. Setting key "cortex_agents_v2" — a JSON array of RunnableAgent rows
//      (editable by an owner via the DB-backed settings layer).
//   2. The built-in catalog below, which mirrors the AgentDefinition v2
//      shape and maps onto the real tool registry.

import { z } from 'zod';
import { getSetting } from '@/lib/db';
import type { RunnableAgent } from '@/lib/runtime/types';

const FallbackAgent = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,48}$/),
  name: z.string().min(1).max(80),
  systemPrompt: z.string().min(1).max(12_000),
  provider: z.string().min(1).max(48),
  model: z.string().min(1).max(96),
  fallbackModels: z.array(z.string().max(96)).max(6).default([]),
  tools: z.array(z.string().max(96)).max(24),
  skills: z.array(z.string().max(48)).max(12).default([]),
  mcpServers: z.array(z.string().max(48)).max(8).default([]),
  permissions: z.object({
    fs: z.enum(['none', 'read-only', 'project-only']),
    network: z.boolean(),
    shell: z.enum(['deny', 'ask', 'allow']),
  }),
  delegation: z.object({
    canSpawn: z.boolean(),
    maxDepth: z.number().int().min(0).max(3),
    maxConcurrent: z.number().int().min(1).max(6),
    allowed: z.array(z.string().max(48)).max(8),
  }),
  memory: z.object({
    read: z.array(z.string()).max(8),
    write: z.array(z.string()).max(8),
  }),
  budget: z.object({
    maxTokensPerRun: z.number().int().min(1000).max(2_000_000),
    maxCostUsd: z.number().min(0).max(100),
    maxSteps: z.number().int().min(1).max(40).optional(),
  }),
  requirePlanApproval: z.boolean().optional(),
  acceptance: z.string().max(2000).optional(),
  privacy: z.enum(['local-only', 'any']).optional(),
  approved: z.boolean(),
});

export const BUILTIN_AGENTS: RunnableAgent[] = [
  {
    id: 'researcher',
    name: 'Researcher',
    systemPrompt:
      'You are Researcher, a careful research agent. Investigate tasks using brain.search and brain.get, read notes before citing them, and save a well-structured markdown artifact with artifact.save before finishing. Cite note ids for every claim. If the brain has no material, say so honestly.',
    provider: 'zai',
    model: 'cortex-zai',
    fallbackModels: ['ollama/llama3.1', 'openrouter/deepseek/deepseek-chat'],
    tools: ['brain.search', 'brain.get', 'artifact.save', 'skill.load'],
    skills: ['web-research', 'cite-sources'],
    mcpServers: [],
    permissions: { fs: 'read-only', network: false, shell: 'deny' },
    delegation: { canSpawn: false, maxDepth: 0, maxConcurrent: 1, allowed: [] },
    memory: { read: ['knowledge'], write: ['agent'] },
    budget: { maxTokensPerRun: 120_000, maxCostUsd: 0.5, maxSteps: 16 },
    requirePlanApproval: true,
    acceptance:
      'The result cites at least one note id for factual claims, or states clearly that the brain has no relevant material. Language is specific, not generic.',
    privacy: 'any',
    approved: true,
  },
  {
    id: 'note-keeper',
    name: 'Note Keeper',
    systemPrompt:
      'You are Note Keeper, a meticulous editor of the second brain. Use brain.search and brain.get to find the relevant note, then improve it with brain.update only when the task clearly asks for a change. Write concise, factual content. Never invent facts that are not supported by existing notes.',
    provider: 'zai',
    model: 'cortex-zai',
    fallbackModels: ['ollama/llama3.1'],
    tools: ['brain.search', 'brain.get', 'brain.update', 'artifact.save', 'skill.load'],
    skills: ['cite-sources'],
    mcpServers: [],
    permissions: { fs: 'project-only', network: false, shell: 'deny' },
    delegation: { canSpawn: false, maxDepth: 0, maxConcurrent: 1, allowed: [] },
    memory: { read: ['knowledge'], write: ['project'] },
    budget: { maxTokensPerRun: 80_000, maxCostUsd: 0.3, maxSteps: 12 },
    requirePlanApproval: false,
    acceptance: 'The result names the note id that was updated and summarizes the change in one sentence.',
    privacy: 'any',
    approved: true,
  },
  {
    id: 'planner',
    name: 'Planner',
    systemPrompt:
      'You are Planner, an orchestrator agent. Break the task into subtasks. You may delegate research to "researcher" and note edits to "note-keeper" via the delegate action. Collect their summaries, then produce one final result that merges the findings and states which child agents contributed what.',
    provider: 'zai',
    model: 'cortex-zai',
    fallbackModels: ['ollama/llama3.1'],
    tools: ['brain.search', 'artifact.save', 'skill.load'],
    skills: ['web-research'],
    mcpServers: [],
    permissions: { fs: 'read-only', network: false, shell: 'deny' },
    delegation: { canSpawn: true, maxDepth: 2, maxConcurrent: 2, allowed: ['researcher', 'note-keeper'] },
    memory: { read: ['knowledge'], write: ['agent'] },
    budget: { maxTokensPerRun: 200_000, maxCostUsd: 1.0, maxSteps: 20 },
    requirePlanApproval: true,
    acceptance:
      'The result reports the outcome of each delegation attempt (allowed or denied) and merges child summaries into one coherent answer.',
    privacy: 'any',
    approved: true,
  },
];

/** Load by id from server-side config and verify the agent is approved. */
export async function loadRunnableAgent(agentId: string): Promise<RunnableAgent> {
  const raw = await getSetting('cortex_agents_v2');
  let agent: RunnableAgent | null = null;
  if (raw) {
    try {
      const rows: unknown = JSON.parse(raw);
      if (Array.isArray(rows)) {
        for (const r of rows) {
          const parsed = FallbackAgent.safeParse(r);
          if (parsed.success && parsed.data.id === agentId) {
            agent = parsed.data as RunnableAgent;
            break;
          }
        }
      }
    } catch {
      // corrupt setting ignored, fall through to builtins
    }
  }
  if (!agent) {
    agent = BUILTIN_AGENTS.find((a) => a.id === agentId) ?? null;
  }
  if (!agent) throw new Error(`unknown agent '${agentId}'`);
  if (!agent.approved) throw new Error(`agent '${agentId}' is not approved`);
  return agent;
}

export async function listRunnableAgents(): Promise<RunnableAgent[]> {
  const raw = await getSetting('cortex_agents_v2');
  if (raw) {
    try {
      const rows: unknown = JSON.parse(raw);
      if (Array.isArray(rows)) {
        const out: RunnableAgent[] = [];
        for (const r of rows) {
          const parsed = FallbackAgent.safeParse(r);
          if (parsed.success && parsed.data.approved) out.push(parsed.data as RunnableAgent);
        }
        if (out.length > 0) return out;
      }
    } catch {
      // fall through
    }
  }
  return BUILTIN_AGENTS;
}
