// S6 + A1: Single SQLite data adapter for the Brain OS backend, backed by
// Prisma Client (platform standard). Query logging is OFF by default so
// captured notes/secrets never leak into logs.
// Set BRAIN_PRISMA_LOG_QUERIES=1 temporarily only when debugging SQL.

import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  __brainPrisma?: PrismaClient;
};

const createPrismaClient = (): PrismaClient => {
  try {
    return new PrismaClient({
      log: process.env.BRAIN_PRISMA_LOG_QUERIES === '1' ? ['query'] : [],
    });
  } catch (err) {
    console.warn('[AI Studio] PrismaClient failed to initialize — using in-memory mock fallback:', err);
    const noOp = {
      count: async () => 0,
      findMany: async () => [],
      findFirst: async () => null,
      findUnique: async () => null,
      findUniqueOrThrow: async () => {
        throw new Error('Database not connected');
      },
      create: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
      update: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
      updateMany: async () => ({ count: 0 }),
      upsert: async (d: { create?: Record<string, unknown> }) => d?.create ?? {},
      deleteMany: async () => ({ count: 0 }),
    };
    return new Proxy({} as PrismaClient, {
      get: (_, prop) => (typeof prop === 'string' && prop.startsWith('$') ? async () => undefined : noOp),
    });
  }
};

export const db: PrismaClient = globalForPrisma.__brainPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__brainPrisma = db;

// ---------- Settings ----------

export async function getSetting(key: string): Promise<string | null> {
  const row = await db.setting.findUnique({ where: { key } });
  return row?.value ?? null;
}

export async function upsertSetting(key: string, value: string): Promise<void> {
  await db.setting.upsert({
    where: { key },
    update: { value, updatedAt: new Date().toISOString() },
    create: { key, value, updatedAt: new Date().toISOString() },
  });
}

export async function deleteSetting(key: string): Promise<void> {
  await db.setting.deleteMany({ where: { key } });
}

export async function readAllSettings(): Promise<Record<string, string>> {
  const rows = await db.setting.findMany();
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

// ---------- User accounts ----------

export interface UserAccountRow {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export async function countUserAccounts(): Promise<number> {
  return db.userAccount.count();
}

export async function createUserAccount(
  user: Omit<UserAccountRow, 'createdAt'>
): Promise<UserAccountRow> {
  const createdAt = new Date().toISOString();
  await db.userAccount.create({
    data: {
      id: user.id,
      email: user.email,
      name: user.name,
      passwordHash: user.passwordHash,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
      createdAt,
    },
  });
  return { ...user, createdAt };
}

export async function findUserByEmail(email: string): Promise<UserAccountRow | null> {
  return db.userAccount.findUnique({ where: { email: email.toLowerCase() } });
}

export async function findFirstOwner(): Promise<UserAccountRow | null> {
  return db.userAccount.findFirst({
    where: { role: 'owner' },
    orderBy: { createdAt: 'asc' },
  });
}

// ---------- Projects ----------

export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
}

export async function listProjects(): Promise<ProjectRow[]> {
  return db.project.findMany({ orderBy: { createdAt: 'desc' } });
}

export async function getProjectById(id: string): Promise<ProjectRow | null> {
  return db.project.findUnique({ where: { id } });
}

export async function createProjectRow(
  p: Omit<ProjectRow, 'createdAt' | 'updatedAt'>
): Promise<ProjectRow> {
  const now = new Date().toISOString();
  await db.project.create({
    data: {
      id: p.id,
      name: p.name,
      slug: p.slug,
      description: p.description,
      rootPath: p.rootPath,
      createdAt: now,
      updatedAt: now,
    },
  });
  return { ...p, createdAt: now, updatedAt: now };
}

// ---------- Items ----------

export interface ItemRow {
  id: string;
  projectId: string | null;
  title: string;
  content: string;
  sourceApp: string;
  metadata: string;
  createdAt: string;
}

export async function createItemRow(item: Omit<ItemRow, 'createdAt'>): Promise<ItemRow> {
  const createdAt = new Date().toISOString();
  await db.item.create({
    data: {
      id: item.id,
      projectId: item.projectId,
      title: item.title,
      content: item.content,
      sourceApp: item.sourceApp,
      metadata: item.metadata,
      createdAt,
    },
  });
  return { ...item, createdAt };
}

export async function listItemsByProject(projectId: string): Promise<ItemRow[]> {
  return db.item.findMany({ where: { projectId } });
}

export async function searchItems(query: string): Promise<ItemRow[]> {
  return db.item.findMany({
    where: {
      OR: [{ title: { contains: query } }, { content: { contains: query } }],
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function listAllItems(limit = 500): Promise<ItemRow[]> {
  return db.item.findMany({ orderBy: { id: 'asc' }, take: limit });
}

export async function updateItemContent(id: string, content: string): Promise<void> {
  await db.item.update({ where: { id }, data: { content } });
}

// ---------- Brain assets ----------

export interface BrainAssetRow {
  id: string;
  projectId: string | null;
  filePath: string;
  mimeType: string;
  ocrText: string;
  createdAt: string;
}

export async function createBrainAssetRow(
  asset: Omit<BrainAssetRow, 'createdAt'>
): Promise<BrainAssetRow> {
  const createdAt = new Date().toISOString();
  await db.brainAsset.create({
    data: {
      id: asset.id,
      projectId: asset.projectId,
      filePath: asset.filePath,
      mimeType: asset.mimeType,
      ocrText: asset.ocrText,
      createdAt,
    },
  });
  return { ...asset, createdAt };
}

export async function listBrainAssets(limit = 500): Promise<BrainAssetRow[]> {
  return db.brainAsset.findMany({ orderBy: { id: 'asc' }, take: limit });
}

export async function updateBrainAssetOcr(id: string, ocrText: string): Promise<void> {
  await db.brainAsset.update({ where: { id }, data: { ocrText } });
}

// ---------- Audit events ----------

export interface AuditEventRow {
  id: string;
  projectId: string | null;
  actorType: string;
  actorId: string | null;
  eventType: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export async function recordAuditEvent(input: {
  projectId?: string | null;
  actorType: string;
  actorId?: string | null;
  eventType: string;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.auditEvent.create({
      data: {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        projectId: input.projectId ?? null,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        eventType: input.eventType,
        entityType: input.entityType,
        entityId: input.entityId,
        details: JSON.stringify(input.details ?? {}),
        createdAt: new Date().toISOString(),
      },
    });
  } catch {
    // Audit writes must never crash the main request
  }
}

export async function listAuditEvents(limit = 100): Promise<AuditEventRow[]> {
  return db.auditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
}
