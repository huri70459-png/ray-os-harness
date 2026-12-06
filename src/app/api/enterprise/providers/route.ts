import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard } from '@/lib/auth';
import { db, recordAuditEvent } from '@/lib/db';
import {
  ensureProvidersSeeded,
  PROVIDER_BLUEPRINTS,
  testProviderConnection,
  validateProviderBaseUrl,
} from '@/lib/enterprise/providers';
import { syncProviderModels } from '@/lib/enterprise/models';
import { deleteProviderSecret, storeProviderSecret } from '@/lib/enterprise/vault';

export const dynamic = 'force-dynamic';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    slug: z.string().min(1),
    baseUrl: z.string().min(1),
    apiKey: z.string().optional(),
    clearApiKey: z.boolean().optional(),
    defaultModel: z.string().optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().min(128).max(2000000).optional(),
    enabled: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('test'),
    slug: z.string().min(1),
  }),
  z.object({
    action: z.literal('sync_models'),
    slug: z.string().min(1),
  }),
]);

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  await ensureProvidersSeeded();
  const rows = await db.provider.findMany({
    include: {
      secret: true,
      models: { orderBy: { displayName: 'asc' } },
      healthChecks: { orderBy: { checkedAt: 'desc' }, take: 3 },
    },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });

  const providers = rows.map((p) => {
    const bp = PROVIDER_BLUEPRINTS.find((b) => b.slug === p.slug);
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      category: p.category,
      baseUrl: p.baseUrl,
      defaultModel: p.defaultModel,
      temperature: p.temperature,
      maxTokens: p.maxTokens,
      enabled: p.enabled,
      status: p.status,
      requiresApiKey: bp?.requiresApiKey ?? true,
      hasSecret: Boolean(p.secret),
      maskedSecret: p.secret?.maskedPreview ?? '',
      keyVersion: p.secret?.keyVersion ?? null,
      lastCheckedAt: p.lastCheckedAt?.toISOString() ?? null,
      lastLatencyMs: p.lastLatencyMs,
      lastError: p.lastError,
      modelCount: p.models.length,
      models: p.models.map((m) => ({
        id: m.id,
        modelId: m.modelId,
        displayName: m.displayName,
        contextWindow: m.contextWindow,
        isDefault: m.isDefault,
        isFavorite: m.isFavorite,
      })),
    };
  });

  return NextResponse.json({ providers });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  if (gate.user && gate.user.role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can manage AI provider credentials.' }, { status: 403 });
  }

  try {
    const body = ActionSchema.parse(await req.json());
    await ensureProvidersSeeded();
    const row = await db.provider.findUnique({ where: { slug: body.slug } });
    if (!row) {
      return NextResponse.json({ error: `Provider not found: ${body.slug}` }, { status: 404 });
    }

    if (body.action === 'save') {
      const urlCheck = validateProviderBaseUrl(
        body.baseUrl,
        row.category as 'cloud' | 'local' | 'gateway'
      );
      if (!urlCheck.ok || !urlCheck.normalized) {
        return NextResponse.json({ error: urlCheck.error ?? 'Invalid URL' }, { status: 400 });
      }

      if (body.clearApiKey) {
        await deleteProviderSecret(row.id, row.slug, gate.user?.id ?? null);
      } else if (body.apiKey && body.apiKey.trim()) {
        await storeProviderSecret(row.id, row.slug, body.apiKey.trim(), gate.user?.id ?? null);
      }

      await db.provider.update({
        where: { id: row.id },
        data: {
          baseUrl: urlCheck.normalized,
          ...(body.defaultModel !== undefined ? { defaultModel: body.defaultModel } : {}),
          ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
          ...(body.maxTokens !== undefined ? { maxTokens: body.maxTokens } : {}),
          ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        },
      });

      await recordAuditEvent({
        actorType: gate.user ? 'user' : 'system',
        actorId: gate.user?.id ?? null,
        eventType: 'provider.config.saved',
        entityType: 'provider',
        entityId: row.slug,
        details: { baseUrl: urlCheck.normalized, enabled: body.enabled ?? row.enabled },
      });

      const health = await testProviderConnection(row.slug, gate.user?.id ?? null);
      return NextResponse.json({ ok: true, health });
    }

    if (body.action === 'test') {
      const health = await testProviderConnection(row.slug, gate.user?.id ?? null);
      return NextResponse.json({ ok: health.ok, health });
    }

    if (body.action === 'sync_models') {
      const result = await syncProviderModels(row.slug, gate.user?.id ?? null);
      return NextResponse.json({ ok: true, syncedCount: result.syncedCount, models: result.models });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Provider operation failed' },
      { status: 400 }
    );
  }
}
