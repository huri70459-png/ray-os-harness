import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard } from '@/lib/auth';
import { listSettings, SETTING_CATEGORIES, updateSettingValue } from '@/lib/enterprise/settings';

export const dynamic = 'force-dynamic';

const PatchSchema = z.object({
  key: z.string().min(1).max(120),
  value: z.any(),
});

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const { searchParams } = new URL(req.url);
  const category = searchParams.get('category') ?? undefined;
  const query = searchParams.get('q') ?? undefined;

  const settings = await listSettings({ category, query });
  return NextResponse.json({
    categories: SETTING_CATEGORIES,
    settings,
  });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  if (gate.user && gate.user.role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can modify enterprise settings.' }, { status: 403 });
  }

  try {
    const body = PatchSchema.parse(await req.json());
    const updated = await updateSettingValue(body.key, body.value, gate.user?.id ?? null);
    return NextResponse.json({ setting: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update setting' },
      { status: 400 }
    );
  }
}
