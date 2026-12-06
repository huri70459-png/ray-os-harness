import { NextRequest, NextResponse } from 'next/server';
import { apiGuard, getAuthState } from '@/lib/auth';
import { db, listAuditEvents } from '@/lib/db';
import { getVaultSummary, rotateVaultKey } from '@/lib/enterprise/vault';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const [auth, vault, auditEvents, permissionAudits, users] = await Promise.all([
    getAuthState(),
    getVaultSummary(),
    listAuditEvents(40),
    db.permissionAudit.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
    db.userAccount.findMany({
      select: { id: true, email: true, name: true, role: true, lastLoginAt: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  return NextResponse.json({
    auth,
    vault,
    users,
    auditEvents: auditEvents.map((e) => ({
      id: e.id,
      actorType: e.actorType,
      actorId: e.actorId,
      eventType: e.eventType,
      entityType: e.entityType,
      entityId: e.entityId,
      details: e.details,
      createdAt: e.createdAt,
    })),
    permissionAudits: permissionAudits.map((p) => ({
      id: p.id,
      runId: p.runId,
      agentId: p.agentId,
      tool: p.tool,
      decision: p.decision,
      reason: p.reason,
      createdAt: p.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  if (gate.user && gate.user.role !== 'owner') {
    return NextResponse.json({ error: 'Only workspace owners can rotate Credential Vault keys.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action === 'rotate_vault_key') {
      const result = await rotateVaultKey(gate.user?.id ?? null);
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: 'Unsupported security action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Security operation failed' },
      { status: 400 }
    );
  }
}
