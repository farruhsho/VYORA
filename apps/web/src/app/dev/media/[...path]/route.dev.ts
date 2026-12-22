import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { NextRequest } from 'next/server';

const ROOT = path.join(process.cwd(), '.kit-media');
const TYPES: Record<string, string> = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.vtt': 'text/vtt; charset=utf-8',
  '.webp': 'image/webp',
  // Takes and key frames of the video studio (dev kit and dev-mock results).
  '.mp4': 'video/mp4',
  '.png': 'image/png',
};

/**
 * Files of `npm run kit:media`. HLS lives under `media/v1/{token}/…`, like the real media server, so the kit also shows
 * that the player puts the newest token into every request. The token `expired` is refused.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  let parts = (await params).path;
  if (parts[0] === 'media' && parts[1] === 'v1') {
    if (parts[2] === 'expired') return new Response(null, { status: 403 });
    parts = parts.slice(3);
  }
  const file = path.join(ROOT, ...parts);
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(ROOT + path.sep)) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file), {
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
