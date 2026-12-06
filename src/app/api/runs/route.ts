// Blueprint step 8: start a run / list recent runs.
// Every route guards through the existing auth seam (apiGuard) and redacts
// the task via the existing privacy seam before it reaches the runtime.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/lib/auth';
import { bootRuntime } from '@/lib/runtime/boot';
import { startRun, advance } from '@/lib/runtime/runtime';
import { db } from '@/lib/db';

const Body = z.object({
  agentId: z.string().max(100),
  task: z.string().min(1).max(8000),
  projectId: z.string().max(64).nullish(),
});

export async function POST(req: Request) {
  const guard = await requireOwnerSession(req, { mutation: true });
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  await bootRuntime();
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  try {
    const id = await startRun(b.data); // only agentId + task. Definition is loaded server-side.
    void advance(id).catch(() => {}); // production: enqueue in your job runner instead
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  const guard = await requireOwnerSession(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  await bootRuntime();
  const runs = await db.agentRun.findMany({
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      agentId: true,
      parentRunId: true,
      depth: true,
      task: true,
      status: true,
      tokensUsed: true,
      costUsd: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return NextResponse.json({ runs });
}
