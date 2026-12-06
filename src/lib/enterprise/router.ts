// Provider-independent AI Router supporting:
// - Default provider
// - Fallback provider
// - Round Robin
// - Cost Optimization
// - Latency Optimization
// - Capability Routing (vision, reasoning, streaming, tool_use, embeddings)

import { db } from '@/lib/db';
import {
  createProviderInstance,
  ensureProvidersSeeded,
  type ModelCapability,
  type ProviderChatInput,
  type ProviderChatOutput,
} from './providers';

export type RoutingStrategy =
  | 'default'
  | 'fallback'
  | 'round-robin'
  | 'cost-optimized'
  | 'latency-optimized'
  | 'capability';

let roundRobinCursor = 0;

export interface EnterpriseRouteDecision {
  providerSlug: string;
  modelId: string;
  strategy: RoutingStrategy;
  reason: string;
}

export async function selectRouteCandidate(opts?: {
  strategy?: RoutingStrategy;
  requiredCapabilities?: ModelCapability[];
  localOnly?: boolean;
}): Promise<EnterpriseRouteDecision[]> {
  await ensureProvidersSeeded();

  const providers = await db.provider.findMany({
    where: {
      enabled: true,
      ...(opts?.localOnly ? { category: 'local' } : {}),
    },
    include: {
      models: true,
      secret: true,
    },
  });

  const requiredCaps = opts?.requiredCapabilities ?? [];
  const candidates: Array<{
    providerSlug: string;
    modelId: string;
    isDefault: boolean;
    cost: number;
    latency: number;
    hasSecretOrLocal: boolean;
  }> = [];

  for (const p of providers) {
    const hasSecretOrLocal = p.category === 'local' || Boolean(p.secret);
    if (!hasSecretOrLocal) continue;

    for (const m of p.models) {
      let caps: ModelCapability[] = [];
      try {
        caps = JSON.parse(m.capabilitiesJson) as ModelCapability[];
      } catch {
        caps = ['streaming'];
      }
      if (requiredCaps.length > 0 && !requiredCaps.every((c) => caps.includes(c))) {
        continue;
      }
      candidates.push({
        providerSlug: p.slug,
        modelId: m.modelId,
        isDefault: m.isDefault,
        cost: m.inputCostPer1M + m.outputCostPer1M,
        latency: p.lastLatencyMs ?? 9999,
        hasSecretOrLocal,
      });
    }
  }

  const strategy = opts?.strategy ?? 'fallback';
  if (candidates.length === 0) return [];

  let ordered = [...candidates];
  if (strategy === 'cost-optimized') {
    ordered.sort((a, b) => a.cost - b.cost);
  } else if (strategy === 'latency-optimized') {
    ordered.sort((a, b) => a.latency - b.latency);
  } else if (strategy === 'round-robin') {
    const offset = roundRobinCursor % ordered.length;
    roundRobinCursor++;
    ordered = [...ordered.slice(offset), ...ordered.slice(0, offset)];
  } else {
    ordered.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  return ordered.map((c) => ({
    providerSlug: c.providerSlug,
    modelId: c.modelId,
    strategy,
    reason: `Selected via ${strategy} routing`,
  }));
}

export async function routeChatCompletion(
  input: Omit<ProviderChatInput, 'model'> & {
    strategy?: RoutingStrategy;
    requiredCapabilities?: ModelCapability[];
    localOnly?: boolean;
  }
): Promise<ProviderChatOutput & { decision: EnterpriseRouteDecision }> {
  const decisions = await selectRouteCandidate({
    strategy: input.strategy,
    requiredCapabilities: input.requiredCapabilities,
    localOnly: input.localOnly,
  });

  if (decisions.length === 0) {
    throw new Error('No enabled enterprise provider matches the requested routing policy.');
  }

  const errors: string[] = [];
  for (const d of decisions) {
    try {
      const provider = await createProviderInstance(d.providerSlug);
      const out = await provider.chat({
        model: d.modelId,
        messages: input.messages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
      });
      return { ...out, decision: d };
    } catch (err) {
      errors.push(`${d.providerSlug}/${d.modelId}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  throw new Error(`All routed providers failed: ${errors.join(' | ')}`);
}
