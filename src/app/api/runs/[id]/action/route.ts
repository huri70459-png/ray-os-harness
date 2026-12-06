// Blueprint step 8: human decisions on a run — plan approval, tool approval,
// cancel and undo. The gate is re-checked server-side on every action.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/lib/auth';
import { bootRuntime } from '@/lib/runtime/boot';
import { resolvePlan, resolveTool, cancelRun } from '@/lib/runtime/runtime';
import { undoRun } from '@/lib/runtime/undo';

const Body = z.discriminatedUnion('type', [
  z.object({ type: z.literal('plan'), approve: z.boolean(), editedPlan: z.string().max(8000).optional() }),
  z.object({ type: z.literal('tool'), approve: z.boolean() }),
  z.object({ type: z.literal('cancel') }),
  z.object({ type: z.literal('undo') }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireOwnerSession(req, { mutation: true });
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  await bootRuntime();
  const { id } = await params;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  try {
    if (b.data.type === 'plan') await resolvePlan(id, b.data.approve, b.data.editedPlan);
    else if (b.data.type === 'tool') await resolveTool(id, b.data.approve);
    else if (b.data.type === 'cancel') await cancelRun(id);
    else return NextResponse.json(await undoRun(id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}
