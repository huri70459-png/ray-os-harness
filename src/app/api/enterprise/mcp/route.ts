import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard, maskSecret } from '@/lib/auth';
import { db, recordAuditEvent } from '@/lib/db';
import { encryptSecret } from '@/lib/enterprise/vault';

export const dynamic = 'force-dynamic';

const CreateMcpSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(80),
  description: z.string().max(300).optional().default(''),
  transport: z.enum(['stdio', 'sse', 'http']),
  endpoint: z.string().min(1).max(500),
  args: z.array(z.string()).optional().default([]),
  authType: z.enum(['none', 'bearer', 'header', 'oauth']).default('none'),
  authToken: z.string().optional(),
  enabled: z.boolean().optional().default(true),
  tools: z.array(z.string()).optional().default([]),
});

const ActionSchema = z.object({
  action: z.enum(['toggle', 'test', 'delete']),
  id: z.string().min(1),
  enabled: z.boolean().optional(),
});

async function ensureDefaultMcpSeeded() {
  const count = await db.mCPServer.count();
  if (count > 0) return;
  await db.mCPServer.create({
    data: {
      name: 'CORTEX Brain Local',
      description: 'Built-in Second Brain search, LLM Wiki reader, and project instruction exporter.',
      transport: 'stdio',
      endpoint: 'npx @cortex/mcp-server',
      argsJson: JSON.stringify(['--transport', 'stdio']),
      authType: 'none',
      enabled: true,
      status: 'connected',
      toolsJson: JSON.stringify(['brain.search', 'brain.get', 'wiki.read', 'project.export_instructions']),
      lastTestedAt: new Date(),
    },
  });
}

function sanitizeMcpView(s: {
  id: string;
  name: string;
  description: string;
  transport: string;
  endpoint: string;
  argsJson: string;
  authType: string;
  authMask: string;
  enabled: boolean;
  status: string;
  lastTestedAt: Date | null;
  lastError: string | null;
  toolsJson: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    transport: s.transport as 'stdio' | 'sse' | 'http',
    endpoint: s.endpoint,
    args: JSON.parse(s.argsJson || '[]') as string[],
    authType: s.authType as 'none' | 'bearer' | 'header' | 'oauth',
    authMask: s.authMask,
    enabled: s.enabled,
    status: s.status as 'connected' | 'disconnected' | 'error',
    lastTestedAt: s.lastTestedAt?.toISOString() ?? null,
    lastError: s.lastError,
    tools: JSON.parse(s.toolsJson || '[]') as string[],
    updatedAt: s.updatedAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  await ensureDefaultMcpSeeded();
  const rows = await db.mCPServer.findMany({ orderBy: { createdAt: 'asc' } });
  return NextResponse.json({ servers: rows.map(sanitizeMcpView) });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const raw = await req.json();
    if (raw && typeof raw.action === 'string') {
      const act = ActionSchema.parse(raw);
      const server = await db.mCPServer.findUnique({ where: { id: act.id } });
      if (!server) return NextResponse.json({ error: 'MCP server not found' }, { status: 404 });

      if (act.action === 'delete') {
        await db.mCPServer.delete({ where: { id: act.id } });
        await recordAuditEvent({
          actorType: gate.user ? 'user' : 'system',
          actorId: gate.user?.id ?? null,
          eventType: 'mcp.server.deleted',
          entityType: 'mcp_server',
          entityId: server.name,
        });
        return NextResponse.json({ ok: true });
      }

      if (act.action === 'toggle') {
        const nextEnabled = act.enabled ?? !server.enabled;
        const updated = await db.mCPServer.update({
          where: { id: act.id },
          data: {
            enabled: nextEnabled,
            status: nextEnabled ? server.status : 'disconnected',
          },
        });
        await recordAuditEvent({
          actorType: gate.user ? 'user' : 'system',
          actorId: gate.user?.id ?? null,
          eventType: 'mcp.server.toggled',
          entityType: 'mcp_server',
          entityId: server.name,
          details: { enabled: nextEnabled },
        });
        return NextResponse.json({ server: sanitizeMcpView(updated) });
      }

      if (act.action === 'test') {
        let status: 'connected' | 'error' = 'connected';
        let lastError: string | null = null;
        if (server.transport === 'http' || server.transport === 'sse') {
          try {
            const parsed = new URL(server.endpoint);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
              throw new Error('Endpoint must use http:// or https://');
            }
            const host = parsed.hostname.toLowerCase();
            if (host === '169.254.169.254' || host.startsWith('169.254.')) {
              throw new Error('Metadata host blocked');
            }
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 3500);
            try {
              const res = await fetch(parsed.toString(), { method: 'HEAD', signal: ctl.signal });
              if (!res.ok && res.status >= 500) {
                throw new Error(`HTTP ${res.status}`);
              }
            } finally {
              clearTimeout(timer);
            }
          } catch (err) {
            status = 'error';
            lastError = err instanceof Error ? err.message : 'Endpoint unreachable';
          }
        }
        const updated = await db.mCPServer.update({
          where: { id: act.id },
          data: { status, lastTestedAt: new Date(), lastError },
        });
        return NextResponse.json({ server: sanitizeMcpView(updated) });
      }
    }

    const input = CreateMcpSchema.parse(raw);
    let encryptedAuthJson: string | undefined;
    let authMask = '';
    if (input.authType !== 'none' && input.authToken?.trim()) {
      const blob = await encryptSecret(input.authToken.trim());
      encryptedAuthJson = JSON.stringify({
        encryptedValue: blob.encryptedValue,
        iv: blob.iv,
        authTag: blob.authTag,
        keyVersion: blob.keyVersion,
      });
      authMask = maskSecret(input.authToken.trim());
    }

    if (input.id) {
      const updated = await db.mCPServer.update({
        where: { id: input.id },
        data: {
          name: input.name.trim(),
          description: input.description.trim(),
          transport: input.transport,
          endpoint: input.endpoint.trim(),
          argsJson: JSON.stringify(input.args),
          authType: input.authType,
          ...(encryptedAuthJson ? { encryptedAuthJson, authMask } : {}),
          ...(input.authType === 'none' ? { encryptedAuthJson: null, authMask: '' } : {}),
          enabled: input.enabled,
          toolsJson: JSON.stringify(input.tools),
        },
      });
      await recordAuditEvent({
        actorType: gate.user ? 'user' : 'system',
        actorId: gate.user?.id ?? null,
        eventType: 'mcp.server.updated',
        entityType: 'mcp_server',
        entityId: updated.name,
      });
      return NextResponse.json({ server: sanitizeMcpView(updated) });
    }

    const created = await db.mCPServer.create({
      data: {
        name: input.name.trim(),
        description: input.description.trim(),
        transport: input.transport,
        endpoint: input.endpoint.trim(),
        argsJson: JSON.stringify(input.args),
        authType: input.authType,
        encryptedAuthJson: encryptedAuthJson ?? null,
        authMask,
        enabled: input.enabled,
        status: input.enabled ? 'connected' : 'disconnected',
        toolsJson: JSON.stringify(input.tools),
      },
    });
    await recordAuditEvent({
      actorType: gate.user ? 'user' : 'system',
      actorId: gate.user?.id ?? null,
      eventType: 'mcp.server.created',
      entityType: 'mcp_server',
      entityId: created.name,
    });
    return NextResponse.json({ server: sanitizeMcpView(created) }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'MCP server operation failed' },
      { status: 400 }
    );
  }
}
