// Blueprint step 8: fetch a single run with steps, artifacts and checkpoints.

import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/lib/auth';
import { bootRuntime } from '@/lib/runtime/boot';
import { db } from '@/lib/db';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireOwnerSession(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  await bootRuntime();
  const { id } = await params;
  const run = await db.agentRun.findUnique({
    where: { id },
    include: {
      steps: { orderBy: { idx: 'asc' } },
      artifacts: true,
      checkpoints: true,
    },
  });
  return run ? NextResponse.json(run) : NextResponse.json({ error: 'not found' }, { status: 404 });
}
