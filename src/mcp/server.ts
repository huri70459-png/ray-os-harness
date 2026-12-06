// Blueprint step 7: MCP server (read-only).
// Run standalone with: bun run mcp:serve  (or: npx tsx src/mcp/server.ts)
//
// Over stdio the server inherits your local user's access. Never expose it
// over HTTP without authentication. NO write tools in v0 — add them later
// behind the same permission gate and an approval queue.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { port } from './port';

const server = new McpServer({ name: 'cortex-brain', version: '0.1.0' });

server.tool(
  'brain_search',
  'Search the Cortex second brain',
  { query: z.string().min(1).max(300), k: z.number().int().min(1).max(10).default(5) },
  async ({ query, k }) => ({
    content: [{ type: 'text', text: JSON.stringify(await port.search(query, k)) }],
  })
);

server.tool(
  'brain_get',
  'Read a note by id',
  { id: z.string().max(100) },
  async ({ id }) => ({
    content: [{ type: 'text', text: JSON.stringify(await port.getNote(id)) }],
  })
);

const isDirectRun =
  typeof process !== 'undefined' &&
  (process.argv[1]?.includes('mcp/server') || process.env.CORTEX_MCP_STANDALONE === '1');

if (isDirectRun) {
  await server.connect(new StdioServerTransport());
}
