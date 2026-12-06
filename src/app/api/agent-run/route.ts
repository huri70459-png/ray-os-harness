import { NextRequest, NextResponse } from 'next/server';
import { checkTrustedRequest } from '@/lib/auth';
import { extractJson, resolveServerModel, runLlmCompletion } from '@/lib/llm';
import { redactSecretsInText } from '@/lib/privacy-redactor';

interface AgentRunPayload {
  agentName: string;
  systemPrompt: string;
  model: string;
  tools: string[];
  delegationAllowed: string[];
  maxTokensPerRun: number;
  task: string;
  ragContext?: string;
}

interface AgentRunResult {
  planSteps?: string[];
  toolCallsUsed?: string[];
  memoryNote?: string;
  finalOutput?: string;
}

const AGENT_SYSTEM_SUFFIX = [
  'Simulate an execution plan within your declared tools and budget, then produce a concrete, high-signal deliverable.',
  'Respond with valid JSON only. No markdown fences, no extra text.',
  'JSON shape:',
  '{',
  '  "planSteps": ["3-5 concrete execution steps taken by this agent."],',
  '  "toolCallsUsed": ["List of authorized tools invoked during the run."],',
  '  "memoryNote": "One concise insight worth saving back to Brain memory.",',
  '  "finalOutput": "Full markdown deliverable answering the task."',
  '}',
].join('\n');

export async function POST(req: NextRequest) {
  const trust = checkTrustedRequest(req);
  if (!trust.ok) {
    return NextResponse.json({ error: trust.error }, { status: trust.status });
  }
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as AgentRunPayload;
    const task = redactSecretsInText((body.task ?? '').trim()).text;
    if (!task) {
      return NextResponse.json({ error: 'Task prompt is required to execute agent.' }, { status: 400 });
    }

    const { routedVia } = resolveServerModel(body.model);

    const userPrompt = [
      `Task Objective: ${task}`,
      `Authorized Tools: ${(body.tools ?? []).join(', ') || 'none'}`,
      `Delegation Targets: ${(body.delegationAllowed ?? []).join(', ') || 'none'}`,
      `Token Budget: ${body.maxTokensPerRun}`,
      body.ragContext ? `Context:\n${body.ragContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const completion = await runLlmCompletion({
      system: `${body.systemPrompt}\n\n${AGENT_SYSTEM_SUFFIX}`,
      messages: [{ role: 'user', content: userPrompt }],
    });

    const parsed = extractJson<AgentRunResult>(completion) ?? {};

    return NextResponse.json({
      routedVia,
      latencyMs: Date.now() - startedAt,
      planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps : ['Analyzed objective', 'Synthesized result'],
      toolCallsUsed: Array.isArray(parsed.toolCallsUsed) ? parsed.toolCallsUsed : (body.tools ?? []).slice(0, 2),
      memoryNote: parsed.memoryNote || '',
      finalOutput: parsed.finalOutput || 'Execution completed.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Agent runtime execution failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
