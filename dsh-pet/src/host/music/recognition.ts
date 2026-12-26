import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MIN_SECONDS = 8;
const MAX_SECONDS = 120;

export interface MusicMatch {
  readonly title: string;
  readonly artist: string;
  readonly recordingId?: string;
  readonly score: number;
}
export type MusicRecognition =
  | { readonly status: 'matched'; readonly match: MusicMatch; readonly alternatives: readonly MusicMatch[] }
  | { readonly status: 'ambiguous'; readonly alternatives: readonly MusicMatch[] }
  | { readonly status: 'not-found'; readonly reason: string };

interface AcoustIdPayload {
  readonly status?: string;
  readonly error?: { readonly message?: string };
  readonly results?: Array<{
    readonly score?: number;
    readonly recordings?: Array<{
      readonly id?: string;
      readonly title?: string;
      readonly artists?: Array<{ readonly name?: string }>;
    }>;
  }>;
}

export function parseAcoustIdMatches(payload: AcoustIdPayload): MusicMatch[] {
  if (payload.status !== 'ok') throw new Error(payload.error?.message || 'AcoustID 查询失败');
  const matches: MusicMatch[] = [];
  for (const result of payload.results ?? []) {
    const score = Number(result.score ?? 0);
    for (const recording of result.recordings ?? []) {
      const title = recording.title?.trim();
      const artist = recording.artists
        ?.map((item) => item.name?.trim())
        .filter(Boolean)
        .join(', ');
      if (title && artist && Number.isFinite(score)) matches.push({ title, artist, recordingId: recording.id, score });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export async function recognizeMusic(input: {
  readonly audio: Uint8Array;
  readonly apiKey: string;
  readonly fpcalcPath?: string;
  readonly signal?: AbortSignal;
}): Promise<MusicRecognition> {
  if (input.audio.byteLength < 32_000 || input.audio.byteLength > MAX_AUDIO_BYTES) {
    return { status: 'not-found', reason: '音频大小不符合要求（32 KB–12 MiB）' };
  }
  if (!input.apiKey.trim()) return { status: 'not-found', reason: '未配置 AcoustID API key' };
  const dir = await mkdtemp(join(tmpdir(), 'bigfish-music-'));
  try {
    const file = join(dir, 'sample-audio');
    await writeFile(file, input.audio);
    const { stdout } = await execFileAsync(input.fpcalcPath || process.env.FPCALC_PATH || 'fpcalc', ['-json', file], {
      timeout: 20_000,
      maxBuffer: 2 * 1024 * 1024,
      signal: input.signal,
      windowsHide: true,
    });
    const raw = JSON.parse(stdout) as { duration?: number; fingerprint?: string };
    const duration = Number(raw.duration);
    const fingerprint = String(raw.fingerprint ?? '');
    if (!Number.isFinite(duration) || duration < MIN_SECONDS || duration > MAX_SECONDS) {
      return { status: 'not-found', reason: '请提供 8–120 秒的清晰音乐片段' };
    }
    if (!fingerprint || !/^\\d+(,\\d+)*$/.test(fingerprint)) throw new Error('Chromaprint 未生成有效指纹');
    const query = new URLSearchParams({
      client: input.apiKey,
      duration: String(Math.round(duration)),
      fingerprint,
      meta: 'recordings',
      format: 'json',
    });
    const response = await fetch('https://api.acoustid.org/v2/lookup?' + query, {
      signal: input.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error('AcoustID HTTP ' + response.status);
    const matches = parseAcoustIdMatches((await response.json()) as AcoustIdPayload);
    if (!matches.length || matches[0].score < 0.72)
      return { status: 'not-found', reason: '曲库没有足够可信的匹配，不会猜测歌名' };
    if (matches[1] && matches[0].score - matches[1].score < 0.08) {
      return { status: 'ambiguous', alternatives: matches.slice(0, 5) };
    }
    return { status: 'matched', match: matches[0], alternatives: matches.slice(1, 5) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
