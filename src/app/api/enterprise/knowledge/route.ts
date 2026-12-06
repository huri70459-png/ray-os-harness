import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard } from '@/lib/auth';
import { db } from '@/lib/db';
import { ingestKnowledgeDocument, searchKnowledgeChunks } from '@/lib/enterprise/knowledge';

export const dynamic = 'force-dynamic';

const IngestSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(500_000),
  sourceType: z.enum(['txt', 'pdf', 'docx', 'csv', 'markdown']).optional(),
  filePath: z.string().max(400).optional(),
  projectId: z.string().nullable().optional(),
  redactSecrets: z.boolean().optional().default(true),
});

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const { searchParams } = new URL(req.url);
  const query = searchParams.get('q')?.trim();
  const projectId = searchParams.get('projectId') || null;

  const sources = await db.knowledgeSource.findMany({
    where: projectId ? { projectId } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const hits = query ? await searchKnowledgeChunks(query, projectId, 10) : [];

  return NextResponse.json({
    sources: sources.map((s) => ({
      id: s.id,
      projectId: s.projectId,
      title: s.title,
      sourceType: s.sourceType,
      filePath: s.filePath,
      chunkCount: s.chunkCount,
      status: s.status,
      progress: s.progress,
      error: s.error,
      createdAt: s.createdAt.toISOString(),
    })),
    hits,
  });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const body = IngestSchema.parse(await req.json());
    const result = await ingestKnowledgeDocument({
      title: body.title,
      content: body.content,
      sourceType: body.sourceType,
      filePath: body.filePath,
      projectId: body.projectId ?? null,
      redactSecrets: body.redactSecrets,
      actorId: gate.user?.id ?? null,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Document ingestion failed' },
      { status: 400 }
    );
  }
}
