// Blueprint step 8: agent catalog for the UI (server-side definitions only).

import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/lib/auth';
import { bootRuntime } from '@/lib/runtime/boot';
import { listRunnableAgents } from '@/lib/agents/load';

export async function GET(req: Request) {
  const guard = await requireOwnerSession(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  await bootRuntime();
  const agents = await listRunnableAgents();
  return NextResponse.json({
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      systemPromptExcerpt: a.systemPrompt.slice(0, 160),
      tools: a.tools,
      skills: a.skills,
      permissions: a.permissions,
      delegation: a.delegation,
      memory: a.memory,
      budget: { maxTokensPerRun: a.budget.maxTokensPerRun, maxCostUsd: a.budget.maxCostUsd, maxSteps: a.budget.maxSteps ?? null },
      requirePlanApproval: a.requirePlanApproval ?? false,
      acceptance: a.acceptance ?? null,
    })),
  });
}
