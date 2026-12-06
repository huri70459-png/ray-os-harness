import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiGuard } from '@/lib/auth';
import { listAllModels, syncProviderModels, updateModelFlags } from '@/lib/enterprise/models';
import type { ModelCapability } from '@/lib/enterprise/providers';

export const dynamic = 'force-dynamic';

const PatchSchema = z.object({
  id: z.string().min(1),
  isFavorite: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  isPinned: z.boolean().optional(),
});

const SyncSchema = z.object({
  providerSlug: z.string().min(1),
});

export async function GET(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: false });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const { searchParams } = new URL(req.url);
  const query = searchParams.get('q') ?? undefined;
  const providerSlug = searchParams.get('provider') ?? undefined;
  const capability = (searchParams.get('capability') ?? undefined) as ModelCapability | 'all' | undefined;
  const favoritesOnly = searchParams.get('favorites') === 'true';

  const models = await listAllModels({ query, providerSlug, capability, favoritesOnly });
  return NextResponse.json({ models });
}

export async function POST(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const body = SyncSchema.parse(await req.json());
    const result = await syncProviderModels(body.providerSlug, gate.user?.id ?? null);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Model sync failed' },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const gate = await apiGuard(req, { mutation: true });
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const body = PatchSchema.parse(await req.json());
    const model = await updateModelFlags(
      body.id,
      {
        isFavorite: body.isFavorite,
        isDefault: body.isDefault,
        isPinned: body.isPinned,
      },
      gate.user?.id ?? null
    );
    return NextResponse.json({ model });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update model' },
      { status: 400 }
    );
  }
}
