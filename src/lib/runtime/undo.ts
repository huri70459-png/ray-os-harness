// Blueprint step 6: checkpoints and undo (hardened).
// Roll back all checkpoints for a run, newest first, via each tool's optional
// undo() — dispatched through the registry so the reversal is defined next to
// the tool that performed the write. Checkpoints whose tool is unknown or has
// no undo are skipped and REPORTED, never silently ignored.

import { db } from '@/lib/db';
import { registry } from '@/lib/tools/registry';
import { setKnowledgePort } from '@/lib/tools/builtin';
import type { KnowledgePort } from '@/lib/tools/builtin';
import { port } from '@/mcp/port';

let kp: KnowledgePort | null = null;
export const bindUndoPort = (p: KnowledgePort) => {
  kp = p;
  setKnowledgePort(p);
};

// Bind the real KnowledgePort once at module load; boot.ts also calls this
// explicitly so the seam stays swappable for tests.
bindUndoPort(port);

export type UndoReport = {
  restored: string[];
  skipped: { tool: string; targetId: string; reason: string }[];
};

/** Roll back all open checkpoints for a run, newest first. */
export async function undoRun(runId: string): Promise<UndoReport> {
  const run = await db.agentRun.findUnique({
    where: { id: runId },
    select: { agentId: true, stateJson: true },
  });
  if (!run) throw new Error('run not found');
  let projectId: string | null = null;
  try {
    projectId = (JSON.parse(run.stateJson || '{}').projectId ?? null) as string | null;
  } catch {
    projectId = null;
  }
  const ctx = { runId, agentId: run.agentId, projectId };

  const cps = await db.checkpoint.findMany({
    where: { runId, restoredAt: null },
    orderBy: { stepIdx: 'desc' },
  });
  const restored: string[] = [];
  const skipped: UndoReport['skipped'] = [];
  for (const cp of cps) {
    const tool = registry.get(cp.tool);
    if (!tool) {
      // unknown tool (unregistered since the checkpoint was taken): skip + report
      skipped.push({ tool: cp.tool, targetId: cp.targetId, reason: 'unknown tool — not registered' });
      continue;
    }
    if (!tool.undo) {
      // registered but not reversible: skip + report
      skipped.push({ tool: cp.tool, targetId: cp.targetId, reason: 'tool has no undo' });
      continue;
    }
    let before: unknown;
    try {
      before = JSON.parse(cp.beforeJson);
    } catch {
      skipped.push({ tool: cp.tool, targetId: cp.targetId, reason: 'checkpoint payload unparseable' });
      continue;
    }
    try {
      await tool.undo(before, cp.targetId, ctx);
    } catch (e) {
      skipped.push({ tool: cp.tool, targetId: cp.targetId, reason: `undo failed: ${(e as Error).message}` });
      continue;
    }
    await db.checkpoint.update({ where: { id: cp.id }, data: { restoredAt: new Date() } });
    restored.push(cp.targetId);
  }
  return { restored, skipped };
}
