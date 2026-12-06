// Blueprint step 3: permission gate.
// Pure decision. Deny wins. Anything not explicitly permitted is denied or
// asked. Args are hashed (never stored raw) so secrets do not land in the
// audit table.

import crypto from 'node:crypto';
import { db } from '@/lib/db';
import type { ToolDef } from './registry';

export type Decision = { decision: 'allow' | 'ask' | 'deny'; reason: string };

export type GateAgent = {
  id: string;
  tools: string[];
  /** MCP servers this agent may call. An mcp.* tool is denied unless its
   *  server is listed here AND permissions.network is true. */
  mcpServers?: string[];
  permissions: { fs: 'none' | 'read-only' | 'project-only'; network: boolean; shell: 'deny' | 'ask' | 'allow' };
  memory: { read: string[]; write: string[] };
  delegation: { canSpawn: boolean };
};

/** Pure decision function. */
export function decide(agent: GateAgent, tool: ToolDef, opts: { preApproved?: boolean } = {}): Decision {
  // HARDENING (MCP): an mcp.<server>.<tool> call is denied unless the agent
  // explicitly lists that server AND has network permission. This holds even
  // if someone granted a broad 'mcp.*' wildcard in the tools list.
  if (tool.name.startsWith('mcp.')) {
    const server = tool.name.split('.')[1] ?? '';
    if (!server || !(agent.mcpServers ?? []).includes(server))
      return { decision: 'deny', reason: `mcp server '${server || '?'}' not listed for agent` };
    if (!agent.permissions.network) return { decision: 'deny', reason: 'network disabled' };
  }

  if (!agent.tools.includes(tool.name) && !agent.tools.includes(tool.name.split('.')[0] + '.*'))
    return { decision: 'deny', reason: 'tool not granted to agent' };

  if (tool.scope) {
    const list = tool.risk === 'write' ? agent.memory.write : agent.memory.read;
    if (!list.includes(tool.scope)) return { decision: 'deny', reason: `memory scope '${tool.scope}' not permitted` };
  }
  switch (tool.risk) {
    case 'read':
      return { decision: 'allow', reason: 'read-only tool' };
    case 'write':
      if (agent.permissions.fs === 'none' && !tool.scope)
        return { decision: 'deny', reason: 'writes disabled' };
      return opts.preApproved
        ? { decision: 'allow', reason: 'user approved' }
        : { decision: 'ask', reason: 'write needs approval' };
    case 'network':
      if (!agent.permissions.network) return { decision: 'deny', reason: 'network disabled' };
      return opts.preApproved
        ? { decision: 'allow', reason: 'user approved' }
        : { decision: 'ask', reason: 'network needs approval' };
    case 'shell':
      if (agent.permissions.shell === 'deny') return { decision: 'deny', reason: 'shell denied' };
      if (agent.permissions.shell === 'allow' || opts.preApproved)
        return { decision: 'allow', reason: 'shell permitted' };
      return { decision: 'ask', reason: 'shell needs approval' };
    case 'spawn':
      return agent.delegation.canSpawn
        ? { decision: 'allow', reason: 'delegation permitted' }
        : { decision: 'deny', reason: 'spawning disabled' };
  }
}

export async function audit(runId: string, agentId: string, tool: string, d: Decision, args: unknown) {
  const argsHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(args ?? null))
    .digest('hex')
    .slice(0, 16);
  await db.permissionAudit.create({
    data: { runId, agentId, tool, decision: d.decision, reason: d.reason, argsHash },
  });
}
