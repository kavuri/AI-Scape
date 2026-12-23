import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SQL_FILE_PATH = path.resolve(
  process.cwd(),
  'public/downloads/plant_species_schema_and_seed.sql'
);

export async function GET() {
  if (!fs.existsSync(SQL_FILE_PATH)) {
    return NextResponse.json(
      { error: 'Plant species SQL export file is not available.' },
      { status: 404 }
    );
  }

  const nodeStream = fs.createReadStream(SQL_FILE_PATH, { highWaterMark: 64 * 1024 });

  const webStream = new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk: string | Buffer) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      });
      nodeStream.on('end', () => {
        controller.close();
      });
      nodeStream.on('error', (err) => {
        controller.error(err);
      });
    },
    cancel() {
      nodeStream.destroy();
    },
  });

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      'Content-Type': 'application/sql; charset=utf-8',
      'Content-Disposition':
        'attachment; filename="ai-scape-plant-species-schema-and-seed.sql"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
