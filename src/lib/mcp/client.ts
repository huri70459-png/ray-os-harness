// Blueprint step 7: MCP client.
// Servers are SERVER-SIDE config only. Never accept a command from the
// browser. Every MCP tool is registered as `network` risk — it needs approval
// and requires `permissions.network` on the agent. Only loosen this per tool,
// and only after you've reviewed that tool.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { registry } from '@/lib/tools/registry';

const SERVERS: Record<string, { command: string; args: string[] }> = JSON.parse(
  process.env.CORTEX_MCP_SERVERS ?? '{}'
);

export async function connectMcp(name: string) {
  const cfg = SERVERS[name];
  if (!cfg) throw new Error(`MCP server '${name}' not configured`);
  const client = new Client({ name: 'cortex', version: '0.1.0' });
  await client.connect(new StdioClientTransport({ command: cfg.command, args: cfg.args }));
  const { tools } = await client.listTools();
  for (const t of tools) {
    registry.register({
      name: `mcp.${name}.${t.name}`,
      description: (t.description ?? '').slice(0, 300),
      risk: 'network', // unknown external tool: treat as needing approval
      input: z.record(z.string(), z.any()),
      run: async (args) => (await client.callTool({ name: t.name, arguments: args })).content,
    });
  }
  return client;
}

/** Connect every configured server at boot; failures are non-fatal. */
export async function connectConfiguredMcpServers(): Promise<string[]> {
  const connected: string[] = [];
  for (const name of Object.keys(SERVERS)) {
    try {
      await connectMcp(name);
      connected.push(name);
    } catch {
      // a broken MCP server must not prevent the runtime from starting
    }
  }
  return connected;
}
