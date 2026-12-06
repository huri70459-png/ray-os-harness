import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard } from '@/lib/auth';
import { db, recordAuditEvent } from '@/lib/db';

export const dynamic = 'force-dynamic';

const UpdateSchema = z.object({
  currentStep: z.number().int().min(1).max(7).optional(),
  completedSteps: z.array(z.number().int().min(1).max(7)).optional(),
  selectedProvider: z.string().min(1).optional(),
  selectedModel: z.string().optional(),
  workspaceFolder: z.string().optional(),
  knowledgeFolder: z.string().optional(),
  enabledFeatures: z
    .object({
      mcp: z.boolean(),
      localModels: z.boolean(),
      memory: z.boolean(),
      knowledge: z.boolean(),
    })
    .optional(),
  completed: z.boolean().optional(),
  dismissed: z.boolean().optional(),
  reset: z.boolean().optional(),
});

async function getOrCreateOnboarding() {
  let row = await db.onboardingState.findUnique({ where: { id: 'default' } });
  if (!row) {
    row = await db.onboardingState.create({ data: { id: 'default' } });
  }
  return {
    currentStep: row.currentStep,
    completedSteps: JSON.parse(row.completedStepsJson) as number[],
    selectedProvider: row.selectedProvider,
    selectedModel: row.selectedModel,
    workspaceFolder: row.workspaceFolder,
    knowledgeFolder: row.knowledgeFolder,
    enabledFeatures: JSON.parse(row.enabledFeaturesJson) as {
      mcp: boolean;
      localModels: boolean;
      memory: boolean;
      knowledge: boolean;
    },
    completed: row.completed,
    dismissed: row.dismissed,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const state = await getOrCreateOnboarding();
  return NextResponse.json({ onboarding: state });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const body = UpdateSchema.parse(await req.json());
    await getOrCreateOnboarding();

    if (body.reset) {
      await db.onboardingState.update({
        where: { id: 'default' },
        data: {
          currentStep: 1,
          completedStepsJson: '[]',
          completed: false,
          dismissed: false,
        },
      });
      return NextResponse.json({ onboarding: await getOrCreateOnboarding() });
    }

    await db.onboardingState.update({
      where: { id: 'default' },
      data: {
        ...(body.currentStep !== undefined ? { currentStep: body.currentStep } : {}),
        ...(body.completedSteps !== undefined ? { completedStepsJson: JSON.stringify(body.completedSteps) } : {}),
        ...(body.selectedProvider !== undefined ? { selectedProvider: body.selectedProvider } : {}),
        ...(body.selectedModel !== undefined ? { selectedModel: body.selectedModel } : {}),
        ...(body.workspaceFolder !== undefined ? { workspaceFolder: body.workspaceFolder } : {}),
        ...(body.knowledgeFolder !== undefined ? { knowledgeFolder: body.knowledgeFolder } : {}),
        ...(body.enabledFeatures !== undefined ? { enabledFeaturesJson: JSON.stringify(body.enabledFeatures) } : {}),
        ...(body.completed !== undefined ? { completed: body.completed } : {}),
        ...(body.dismissed !== undefined ? { dismissed: body.dismissed } : {}),
      },
    });

    if (body.completed) {
      if (body.workspaceFolder) {
        await db.settingItem.updateMany({
          where: { key: 'workspace.rootFolder' },
          data: { valueJson: JSON.stringify(body.workspaceFolder) },
        });
      }
      if (body.knowledgeFolder) {
        await db.settingItem.updateMany({
          where: { key: 'knowledge.vaultFolder' },
          data: { valueJson: JSON.stringify(body.knowledgeFolder) },
        });
      }
      if (body.selectedModel && body.selectedProvider) {
        await db.settingItem.updateMany({
          where: { key: 'models.default' },
          data: { valueJson: JSON.stringify(`${body.selectedProvider}/${body.selectedModel}`) },
        });
      }
      await recordAuditEvent({
        actorType: gate.user ? 'user' : 'system',
        actorId: gate.user?.id ?? null,
        eventType: 'onboarding.completed',
        entityType: 'onboarding',
        entityId: 'default',
        details: { provider: body.selectedProvider, model: body.selectedModel },
      });
    }

    return NextResponse.json({ onboarding: await getOrCreateOnboarding() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update onboarding state' },
      { status: 400 }
    );
  }
}
