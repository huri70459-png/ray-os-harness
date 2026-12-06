// Blueprint step 8: runtime boot.
// Register built-in tools + skills, bind the undo port to the real
// KnowledgePort, connect any configured MCP servers, and make sure the Brain
// has a few real notes so brain.* tools operate on live data.
// Every /api/runs route imports this module first.

import '@/lib/tools/builtin';
import '@/lib/skills/skills';
import { bindUndoPort } from './undo';
import { port } from '@/mcp/port';
import { connectConfiguredMcpServers } from '@/lib/mcp/client';
import { db, getSetting, upsertSetting } from '@/lib/db';
import { randomUUID } from 'node:crypto';

let booted: Promise<void> | null = null;

const SEED_NOTES: { title: string; content: string }[] = [
  {
    title: 'CORTEX Storage Abstraction: SQLite + Postgres',
    content:
      'Keep one storage interface between local desktop (SQLite + FTS5 + sqlite-vec) and cloud deployment (Postgres + pgvector). Avoid storing JSON blobs as unindexed strings once agent queries scale. The Item table is the shared knowledge surface for the runtime KnowledgePort.',
  },
  {
    title: 'Agent Runtime Safeguards',
    content:
      'Durable runs persist every model, tool, judge and delegation step in RunStep rows, so a crashed process can resume by rebuilding the transcript from the database. Plan approval pauses a run in status awaiting_plan; tool approval pauses it in awaiting_tool. Children receive at most half of the remaining token and cost budget.',
  },
  {
    title: 'Permission Gate Rules',
    content:
      'Deny always wins. Read tools are allowed once the agent has the tool granted and the memory scope permitted. Write and network tools ask for human approval unless pre-approved. Shell tools follow the per-agent shell policy (deny, ask, allow). Every decision is audited with a SHA-256 hash of the arguments, never the raw arguments.',
  },
  {
    title: 'Undo and Checkpoints',
    content:
      'Before a write tool runs, its snapshot function records the previous state in a Checkpoint row. Undo replays checkpoints newest-first and restores each target to its before state, then marks the checkpoint restored so it never double-applies.',
  },
  {
    title: 'MCP Interoperability',
    content:
      'The cortex-brain MCP server exposes brain_search and brain_get over stdio. It is read-only in v0. MCP clients registered by the runtime are treated as network-risk tools: they require permissions.network and per-call approval until reviewed.',
  },
  {
    title: 'Instruction Hierarchy',
    content:
      'Prompt layers compile in order: global.md, then the project AGENTS.md, then the agent system prompt. Later layers win on conflict, and no layer can override system safety limits. Each run records a hash of the compiled instructions it used.',
  },
];

async function ensureSeedNotes() {
  const flag = await getSetting('cortex_runtime_seed_v1');
  if (flag) return;
  const count = await db.item.count();
  if (count === 0) {
    for (const n of SEED_NOTES) {
      await db.item.create({
        data: {
          id: `item-${randomUUID().slice(0, 8)}`,
          projectId: null,
          title: n.title,
          content: n.content,
          sourceApp: 'cortex-runtime-seed',
          metadata: JSON.stringify({ origin: 'runtime-boot' }),
          createdAt: new Date().toISOString(),
        },
      });
    }
  }
  await upsertSetting('cortex_runtime_seed_v1', new Date().toISOString());
}

async function doBoot() {
  bindUndoPort(port);
  await ensureSeedNotes();
  try {
    await connectConfiguredMcpServers();
  } catch {
    // MCP servers are optional; absence must not break the runtime
  }
}

/** Idempotent boot — safe to import from every route. */
export function bootRuntime(): Promise<void> {
  if (!booted) {
    booted = doBoot().catch((e) => {
      booted = null;
      throw e;
    });
  }
  return booted;
}
