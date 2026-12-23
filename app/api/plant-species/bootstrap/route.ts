import { NextResponse } from 'next/server';
import { ensurePlantSpeciesBootstrapped } from '@/src/db/bootstrap.ts';
import {
  backfillSpeciesEmbeddings,
  getOrCreateSqlUser,
  getPlantSpeciesStats,
} from '@/src/db/plantSpeciesService.ts';
import { verifyBearerRequest } from '@/src/lib/auth-server.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const decoded = await verifyBearerRequest(req);
  if (!decoded) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    await getOrCreateSqlUser(decoded.uid, decoded.email || '');

    const body = (await req.json().catch(() => ({}))) as {
      backfillEmbeddings?: boolean;
      maxEmbeddingRows?: number;
    };

    const bootstrap = await ensurePlantSpeciesBootstrapped();

    let backfill: { updated: number; remaining: number } | null = null;
    if (body.backfillEmbeddings === true) {
      const maxRows =
        typeof body.maxEmbeddingRows === 'number' && Number.isFinite(body.maxEmbeddingRows)
          ? Math.min(100, Math.max(1, Math.round(body.maxEmbeddingRows)))
          : 25;
      backfill = await backfillSpeciesEmbeddings(maxRows);
    }

    const stats = await getPlantSpeciesStats();

    return NextResponse.json({
      bootstrap,
      backfill,
      stats,
    });
  } catch (error) {
    console.error('POST /api/plant-species/bootstrap error:', error);
    return NextResponse.json(
      { error: 'Unable to run plant species bootstrap right now.' },
      { status: 500 }
    );
  }
}
