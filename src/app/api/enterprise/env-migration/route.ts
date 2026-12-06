import { NextRequest, NextResponse } from 'next/server';
import { apiGuard } from '@/lib/auth';
import { acknowledgeEnvMigration, runEnvToSettingsMigration } from '@/lib/enterprise/settings';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const report = await runEnvToSettingsMigration(false);
  return NextResponse.json({ report });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === 'acknowledge') {
    const report = await acknowledgeEnvMigration();
    return NextResponse.json({ report });
  }

  const report = await runEnvToSettingsMigration(true);
  return NextResponse.json({ report });
}
