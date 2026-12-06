// Enterprise Model Registry & Synchronization Service.
// Auto-discovers models from configured providers and manages Favorite, Default, and Pinned state.

import { db, recordAuditEvent } from '@/lib/db';
import { createProviderInstance, ensureProvidersSeeded, type ModelCapability } from './providers';

export interface ModelView {
  id: string;
  providerId: string;
  providerSlug: string;
  providerName: string;
  providerStatus: string;
  modelId: string;
  displayName: string;
  contextWindow: number;
  capabilities: ModelCapability[];
  inputCostPer1M: number;
  outputCostPer1M: number;
  isFavorite: boolean;
  isDefault: boolean;
  isPinned: boolean;
  updatedAt: string;
}

export async function listAllModels(filters?: {
  query?: string;
  providerSlug?: string;
  capability?: ModelCapability | 'all';
  favoritesOnly?: boolean;
}): Promise<ModelView[]> {
  await ensureProvidersSeeded();
  const rows = await db.modelEntry.findMany({
    include: { provider: true },
    orderBy: [{ isDefault: 'desc' }, { isPinned: 'desc' }, { isFavorite: 'desc' }, { displayName: 'asc' }],
  });

  const q = filters?.query?.trim().toLowerCase() ?? '';
  const slugFilter = filters?.providerSlug && filters.providerSlug !== 'all' ? filters.providerSlug : null;
  const capFilter = filters?.capability && filters.capability !== 'all' ? filters.capability : null;

  return rows
    .map((r) => {
      let caps: ModelCapability[] = [];
      try {
        caps = JSON.parse(r.capabilitiesJson) as ModelCapability[];
      } catch {
        caps = ['streaming'];
      }
      return {
        id: r.id,
        providerId: r.providerId,
        providerSlug: r.provider.slug,
        providerName: r.provider.name,
        providerStatus: r.provider.status,
        modelId: r.modelId,
        displayName: r.displayName,
        contextWindow: r.contextWindow,
        capabilities: caps,
        inputCostPer1M: r.inputCostPer1M,
        outputCostPer1M: r.outputCostPer1M,
        isFavorite: r.isFavorite,
        isDefault: r.isDefault,
        isPinned: r.isPinned,
        updatedAt: r.updatedAt.toISOString(),
      };
    })
    .filter((m) => {
      if (slugFilter && m.providerSlug !== slugFilter) return false;
      if (filters?.favoritesOnly && !m.isFavorite) return false;
      if (capFilter && !m.capabilities.includes(capFilter)) return false;
      if (q) {
        const hay = `${m.displayName} ${m.modelId} ${m.providerName} ${m.capabilities.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export async function syncProviderModels(providerSlug: string, actorId?: string | null): Promise<{
  syncedCount: number;
  models: ModelView[];
}> {
  await ensureProvidersSeeded();
  const providerRow = await db.provider.findUnique({ where: { slug: providerSlug } });
  if (!providerRow) throw new Error(`Unknown provider: ${providerSlug}`);

  const instance = await createProviderInstance(providerSlug);
  const discovered = await instance.listModels();

  for (const m of discovered) {
    await db.modelEntry.upsert({
      where: { providerId_modelId: { providerId: providerRow.id, modelId: m.modelId } },
      update: {
        displayName: m.displayName,
        contextWindow: m.contextWindow,
        capabilitiesJson: JSON.stringify(m.capabilities),
        inputCostPer1M: m.inputCostPer1M,
        outputCostPer1M: m.outputCostPer1M,
      },
      create: {
        providerId: providerRow.id,
        modelId: m.modelId,
        displayName: m.displayName,
        contextWindow: m.contextWindow,
        capabilitiesJson: JSON.stringify(m.capabilities),
        inputCostPer1M: m.inputCostPer1M,
        outputCostPer1M: m.outputCostPer1M,
      },
    });
  }

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'models.synced',
    entityType: 'provider',
    entityId: providerSlug,
    details: { count: discovered.length },
  });

  const models = await listAllModels({ providerSlug });
  return { syncedCount: discovered.length, models };
}

export async function updateModelFlags(
  modelEntryId: string,
  patch: { isFavorite?: boolean; isDefault?: boolean; isPinned?: boolean },
  actorId?: string | null
): Promise<ModelView> {
  const existing = await db.modelEntry.findUnique({
    where: { id: modelEntryId },
    include: { provider: true },
  });
  if (!existing) throw new Error('Model not found');

  if (patch.isDefault) {
    await db.modelEntry.updateMany({
      where: { isDefault: true },
      data: { isDefault: false },
    });
    await db.settingItem.updateMany({
      where: { key: 'models.default' },
      data: { valueJson: JSON.stringify(`${existing.provider.slug}/${existing.modelId}`) },
    });
  }

  const updated = await db.modelEntry.update({
    where: { id: modelEntryId },
    data: {
      ...(patch.isFavorite !== undefined ? { isFavorite: patch.isFavorite } : {}),
      ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
      ...(patch.isPinned !== undefined ? { isPinned: patch.isPinned } : {}),
    },
    include: { provider: true },
  });

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'model.updated',
    entityType: 'model',
    entityId: `${updated.provider.slug}/${updated.modelId}`,
    details: patch,
  });

  return {
    id: updated.id,
    providerId: updated.providerId,
    providerSlug: updated.provider.slug,
    providerName: updated.provider.name,
    providerStatus: updated.provider.status,
    modelId: updated.modelId,
    displayName: updated.displayName,
    contextWindow: updated.contextWindow,
    capabilities: JSON.parse(updated.capabilitiesJson) as ModelCapability[],
    inputCostPer1M: updated.inputCostPer1M,
    outputCostPer1M: updated.outputCostPer1M,
    isFavorite: updated.isFavorite,
    isDefault: updated.isDefault,
    isPinned: updated.isPinned,
    updatedAt: updated.updatedAt.toISOString(),
  };
}
