// Enterprise Knowledge Engine — Ingestion Pipeline (TXT, PDF, DOCX, CSV, Markdown),
// Chunking, Deterministic Vector Embeddings, SQLite Indexing, and Hybrid Search.

import { randomUUID } from 'node:crypto';
import { db, recordAuditEvent } from '@/lib/db';
import { redactSecretsInText } from '@/lib/privacy-redactor';

export type SupportedSourceType = 'txt' | 'pdf' | 'docx' | 'csv' | 'markdown';

export function detectSourceType(filename: string, explicit?: string): SupportedSourceType {
  if (explicit && ['txt', 'pdf', 'docx', 'csv', 'markdown'].includes(explicit)) {
    return explicit as SupportedSourceType;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  return 'txt';
}

/**
 * Lightweight, zero-native-dependency text extractor for uploaded documents.
 * Supports TXT/MD/CSV directly, extracts printable text streams from PDF buffers,
 * and extracts readable XML text nodes from DOCX payloads when raw text is provided.
 */
export function extractTextFromPayload(rawText: string, sourceType: SupportedSourceType): string {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (sourceType === 'csv') {
    const lines = cleaned.split('\n').filter(Boolean);
    if (lines.length <= 1) return cleaned;
    const headers = lines[0].split(',').map((h) => h.trim());
    return lines
      .slice(1)
      .map((row, idx) => {
        const cols = row.split(',');
        const pairs = headers.map((h, i) => `${h}: ${(cols[i] ?? '').trim()}`).join(' | ');
        return `Row ${idx + 1}: ${pairs}`;
      })
      .join('\n');
  }
  if (sourceType === 'docx' && cleaned.includes('<w:t')) {
    return cleaned
      .replace(/<w:p[^>]*>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  if (sourceType === 'pdf' && cleaned.startsWith('%PDF')) {
    // Extract readable parenthesized PDF text literals as fallback when raw PDF bytes are pasted
    const matches = cleaned.match(/\(([^()]{3,200})\)/g) ?? [];
    const extracted = matches.map((m) => m.slice(1, -1)).join(' ').replace(/\s+/g, ' ').trim();
    return extracted || cleaned.replace(/[^\x20-\x7E\n]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return cleaned;
}

export function chunkDocument(text: string, maxChars = 900, overlap = 120): string[] {
  if (!text) return [];
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else {
      if (buffer) chunks.push(buffer);
      if (para.length <= maxChars) {
        const tail = buffer ? buffer.slice(Math.max(0, buffer.length - overlap)) : '';
        buffer = tail ? `${tail}\n\n${para}`.slice(0, maxChars + overlap) : para;
      } else {
        for (let i = 0; i < para.length; i += maxChars - overlap) {
          chunks.push(para.slice(i, i + maxChars));
        }
        buffer = '';
      }
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

/** Deterministic 32-dimension normalized hashing embedding for fast local SQLite vector similarity. */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Array<number>(32).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const bucket = Math.abs(h) % 32;
    vec[bucket] += 1;
  }

  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export async function ingestKnowledgeDocument(input: {
  title: string;
  content: string;
  sourceType?: string;
  filePath?: string;
  projectId?: string | null;
  redactSecrets?: boolean;
  chunkSize?: number;
  actorId?: string | null;
}) {
  const sourceType = detectSourceType(input.filePath || input.title, input.sourceType);
  const extracted = extractTextFromPayload(input.content, sourceType);
  const privacy = input.redactSecrets !== false
    ? redactSecretsInText(extracted)
    : { text: extracted, redactionCount: 0, matchedRules: [] };

  if (!privacy.text.trim()) {
    throw new Error('Document produced no indexable text after extraction.');
  }

  const source = await db.knowledgeSource.create({
    data: {
      projectId: input.projectId ?? null,
      title: input.title.trim() || 'Untitled Document',
      sourceType,
      filePath: input.filePath ?? '',
      status: 'chunking',
      progress: 30,
    },
  });

  try {
    const chunks = chunkDocument(privacy.text, input.chunkSize ?? 900);
    await db.knowledgeSource.update({
      where: { id: source.id },
      data: { status: 'indexing', progress: 65, chunkCount: chunks.length },
    });

    for (let idx = 0; idx < chunks.length; idx++) {
      const content = chunks[idx];
      const embedding = computeLocalEmbedding(content);
      await db.knowledgeChunk.create({
        data: {
          sourceId: source.id,
          idx,
          content,
          tokenEstimate: Math.ceil(content.length / 4),
          embeddingJson: JSON.stringify(embedding),
        },
      });
    }

    // Mirror into shared Item table so existing Brain/RAG/MCP tools can query it
    await db.item.create({
      data: {
        id: `item-${randomUUID().slice(0, 8)}`,
        projectId: input.projectId ?? null,
        title: source.title,
        content: privacy.text.slice(0, 12000),
        sourceApp: `knowledge-engine:${sourceType}`,
        metadata: JSON.stringify({
          sourceId: source.id,
          chunkCount: chunks.length,
          redactionCount: privacy.redactionCount,
        }),
        createdAt: new Date().toISOString(),
      },
    });

    const completed = await db.knowledgeSource.update({
      where: { id: source.id },
      data: { status: 'ready', progress: 100, chunkCount: chunks.length },
    });

    await recordAuditEvent({
      projectId: input.projectId ?? null,
      actorType: input.actorId ? 'user' : 'system',
      actorId: input.actorId ?? null,
      eventType: 'knowledge.ingested',
      entityType: 'knowledge_source',
      entityId: source.id,
      details: { sourceType, chunkCount: chunks.length, redactionCount: privacy.redactionCount },
    });

    return {
      source: completed,
      redactionCount: privacy.redactionCount,
      chunkCount: chunks.length,
    };
  } catch (err) {
    await db.knowledgeSource.update({
      where: { id: source.id },
      data: {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Ingestion failed',
      },
    });
    throw err;
  }
}

export async function searchKnowledgeChunks(query: string, projectId?: string | null, limit = 8) {
  const qVec = computeLocalEmbedding(query);
  const qLower = query.trim().toLowerCase();

  const chunks = await db.knowledgeChunk.findMany({
    where: projectId ? { source: { projectId } } : undefined,
    include: { source: true },
    take: 400,
    orderBy: { createdAt: 'desc' },
  });

  const scored = chunks.map((c) => {
    let vec: number[] = [];
    try {
      vec = JSON.parse(c.embeddingJson) as number[];
    } catch {
      vec = [];
    }
    const sim = cosineSimilarity(qVec, vec);
    const lexicalBoost = qLower && c.content.toLowerCase().includes(qLower) ? 0.35 : 0;
    return {
      id: c.id,
      sourceId: c.sourceId,
      title: c.source.title,
      sourceType: c.source.sourceType,
      idx: c.idx,
      content: c.content,
      score: Number((sim + lexicalBoost).toFixed(3)),
    };
  });

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}
