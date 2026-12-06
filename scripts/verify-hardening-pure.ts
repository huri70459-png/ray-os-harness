// Pure hardening tests (no DB writes, no model calls). Run with:
//   DATABASE_URL="file:./db/verify-runtime.db" bun scripts/verify-hardening-pure.ts
// The gate imports the DB module, so the variable must be set.
//
// Disclosed adaptations vs the patch text (none weaken an assertion):
//  1. Scratch-DB safety guard, same as verify-runtime.ts (never touch a real DB).
//  2. The gate module is loaded via dynamic import and its exports are
//     checked explicitly, so on the OLD gate (which does not export
//     mcpServerOf) the affected tests record FAIL instead of the whole
//     script dying at import-link time. Same approved pattern as
//     lockConfig/sweepStuckRuns in I13/I16 of verify-runtime.ts.
//  3. t() accepts a thunk so old-code TypeErrors (the old gate has no
//     `default:` case and returns undefined for unknown risks) are recorded
//     as per-test FAILs instead of crashing the suite.
//  4. The redaction test is REWRITTEN per review: the original
//     "redactDeep matches redactor on every string" check was tautological.
//     The rewritten version uses a secret pattern the redactor provably
//     detects, asserts the raw secret is absent from redactDeep's output,
//     and asserts the input object was not mutated. Strict, not weaker.

if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('verify-runtime')) {
  console.error('SAFETY: refusing to run — set DATABASE_URL to the scratch verify-runtime.db');
  process.exit(2);
}

import { z } from 'zod';
import { checkDelegation } from '@/lib/runtime/delegation';
import { redactDeep, sanitizeEcho } from '@/lib/runtime/redact';
import { redactSecretsInText } from '@/lib/privacy-redactor';
import { decide, type GateAgent } from '@/lib/tools/gate';
import type { ToolDef } from '@/lib/tools/registry';

let pass = 0,
  fail = 0;
const t = (name: string, check: boolean | (() => boolean)) => {
  try {
    const ok = typeof check === 'function' ? (check as () => boolean)() : check;
    if (ok) {
      pass++;
      console.log(`PASS ${name}`);
    } else {
      fail++;
      console.log(`FAIL ${name}`);
    }
  } catch (e) {
    fail++;
    console.log(`FAIL ${name} — threw: ${(e as Error).message}`);
  }
};

// Gate exports that only exist after the patch: checked via the loaded
// module so old code yields a recorded FAIL, not a link-time crash.
type GateExtras = { mcpServerOf?: (toolName: string) => string | null };
const gate = (await import('@/lib/tools/gate')) as unknown as GateExtras;

const tool = (name: string, risk: string, scope?: string) =>
  ({ name, description: '', risk, scope, input: z.object({}), run: async () => null }) as unknown as ToolDef;
const agent = (o: Partial<GateAgent> = {}): GateAgent => ({
  id: 'a', tools: ['brain.*', 'fs.write', 'mcp.*'], mcpServers: [],
  permissions: { fs: 'read-only', network: false, shell: 'deny' },
  memory: { read: ['knowledge'], write: ['project'] }, delegation: { canSpawn: false }, ...o,
});
const base = { canSpawn: true, allowed: ['c'], targetAgentId: 'c', parentDepth: 0, maxDepth: 2,
  maxConcurrent: 2, activeChildren: 0, remainingTokens: 1000, remainingCostUsd: 1 };

// delegation
t('delegation ok halves budget', (() => { const r = checkDelegation(base); return r.ok && r.childBudget.maxTokensPerRun === 500 && r.childBudget.maxCostUsd === 0.5; })());
t('canSpawn false denied', !checkDelegation({ ...base, canSpawn: false }).ok);
t('not allowed denied', !checkDelegation({ ...base, targetAgentId: 'x' }).ok);
t('depth > maxDepth denied', !checkDelegation({ ...base, parentDepth: 2 }).ok);
t('global cap 3 respected even if maxDepth 9', checkDelegation({ ...base, maxDepth: 9, parentDepth: 2 }).ok && !checkDelegation({ ...base, maxDepth: 9, parentDepth: 3 }).ok);
t('concurrency denied', !checkDelegation({ ...base, activeChildren: 2 }).ok);
t('maxConcurrent 0 denied', !checkDelegation({ ...base, maxConcurrent: 0 }).ok);
t('zero token budget denied (no 1000 floor)', !checkDelegation({ ...base, remainingTokens: 1 }).ok);
t('zero cost budget denied', !checkDelegation({ ...base, remainingCostUsd: 0 }).ok);

// gate
t('unscoped write with read-only fs is DENIED', () => decide(agent(), tool('fs.write', 'write')).decision === 'deny');
t('unscoped write with project-only asks', () => decide(agent({ permissions: { fs: 'project-only', network: false, shell: 'deny' } }), tool('fs.write', 'write')).decision === 'ask');
t('scoped write asks', () => decide(agent(), tool('brain.update', 'write', 'project')).decision === 'ask');
t('unknown risk denied', () => decide(agent(), tool('brain.x', 'banana')).decision === 'deny');
t('mcp not listed denied', () => decide(agent({ permissions: { fs: 'none', network: true, shell: 'deny' } }), tool('mcp.gh.list', 'network')).decision === 'deny');
t('mcp listed + network false denied', () => decide(agent({ mcpServers: ['gh'] }), tool('mcp.gh.list', 'network')).decision === 'deny');
t('mcp listed + network true asks', () => decide(agent({ mcpServers: ['gh'], permissions: { fs: 'none', network: true, shell: 'deny' } }), tool('mcp.gh.list', 'network')).decision === 'ask');
t('mcp bad server name denied', () => decide(agent({ mcpServers: ['G H'] }), tool('mcp.G H.x', 'network')).decision === 'deny');
t('mcpServerOf parses dotted tool names', () => {
  if (!gate.mcpServerOf) throw new Error('old gate does not export mcpServerOf (patch replaces gate.ts)');
  return gate.mcpServerOf('mcp.gh.a.b') === 'gh' && gate.mcpServerOf('mcp.gh') === null;
});

// redaction / sanitising — rewritten redaction test per review
const SECRET = 'sk-test-FAKE-000000000000';
t('redactor really detects the chosen secret pattern', () => {
  const r = redactSecretsInText(SECRET);
  return r.text !== SECRET && r.redactionCount > 0 && r.text.includes('[REDACTED_API_KEY]');
});
const nested = { a: ['x ' + SECRET, { b: SECRET }] };
t('redactDeep strips the raw secret from its output', () => {
  const out = JSON.stringify(redactDeep(nested));
  return !out.includes(SECRET) && out.includes('[REDACTED_API_KEY]');
});
t('redactDeep does not mutate its input', () => JSON.stringify(nested).includes(SECRET));
t('sanitizeEcho strips markup and control chars', sanitizeEcho('a<b>\u0000c') === 'a&lt;b&gt; c');
t('sanitizeEcho caps length', sanitizeEcho('x'.repeat(500)).length === 200);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
