// Blueprint step 7 seam: the KnowledgePort implementation.
// This is the single integration point between the agent runtime, the MCP
// server and the undo engine — and the existing Brain OS data layer
// (Prisma `Item` table, the same rows that /api/search and project-scan use).

import { randomUUID } from 'node:crypto';
import { db } from '@/lib/db';
import type { KnowledgePort } from '@/lib/tools/builtin';

const SNIPPET_LEN = 280;

function snippetOf(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  return flat.length > SNIPPET_LEN ? `${flat.slice(0, SNIPPET_LEN)}...` : flat;
}

export const port: KnowledgePort = {
  async search(q, k) {
    const rows = await db.item.findMany({
      where: {
        OR: [{ title: { contains: q } }, { content: { contains: q } }],
      },
      orderBy: { createdAt: 'desc' },
      take: Math.max(k * 4, 12),
    });
    const ql = q.toLowerCase();
    const scored = rows
      .map((r) => {
        const title = r.title.toLowerCase();
        const body = r.content.toLowerCase();
        let score = 0;
        if (title.includes(ql)) score += 5;
        if (body.includes(ql)) score += 2;
        if (title.split(/\s+/).some((w) => w && ql.includes(w))) score += 1;
        return { r, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    return scored.map(({ r }) => ({ id: r.id, title: r.title, snippet: snippetOf(r.content) }));
  },

  async getNote(id) {
    const row = await db.item.findUnique({ where: { id } });
    if (!row) return null;
    return { id: row.id, title: row.title, body: row.content };
  },

  async updateNote(id, body) {
    await db.item.update({ where: { id }, data: { content: body } });
  },

  async createNote(title, body) {
    const row = await db.item.create({
      data: {
        id: `item-${randomUUID().slice(0, 8)}`,
        projectId: null,
        title: title.slice(0, 200),
        content: body.slice(0, 50_000),
        sourceApp: 'cortex-agent',
        metadata: JSON.stringify({ origin: 'agent-runtime' }),
        createdAt: new Date().toISOString(),
      },
    });
    return { id: row.id };
  },
};
