/**
 * Host-only Chromaprint + AcoustID exact-recording recognition.
 * This is one backend, not a general music-understanding or cover-identification model.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MIN_DURATION_SECONDS = 5;
const MAX_DURATION_SECONDS = 120;
const DEFAULT_MATCH_THRESHOLD = 0.72;

export interface MusicRecognitionMatch {
  readonly title: string;
  readonly artist: string;
  readonly recordingId?: string;
  readonly score: number;
}

export type MusicRecognitionResult =
  | { readonly status: 'matched'; readonly match: MusicRecognitionMatch; readonly alternatives: readonly MusicRecognitionMatch[] }
  | { readonly status: 'ambiguous'; readonly alternatives: readonly MusicRecognitionMatch[] }
  | { readonly status: 'not-found'; readonly reason: string }
  | { readonly status: 'engine-error'; readonly stage: 'fingerprint' | 'catalog' | 'configuration'; readonly reason: string };

interface FingerprintOutput {
  readonly duration: number;
  readonly fingerprint: string;
}
interface AcoustIdRecording {
  readonly id?: string;
  readonly title?: string;
  readonly artists?: Array<{ readonly name?: string }>;
}
interface AcoustIdResult {
  readonly score?: number;
  readonly recordings?: AcoustIdRecording[];
}
interface AcoustIdResponse {
  readonly status?: string;
  readonly error?: { readonly message?: string };
  readonly results?: AcoustIdResult[];
}

export function parseFingerprintOutput(stdout: string): FingerprintOutput {
  const values = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const index = line.indexOf('=');
    if (index > 0) values.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  const duration = Number(values.get('DURATION'));
  const fingerprint = values.get('FINGERPRINT') ?? '';
  if (!Number.isFinite(duration) || duration < MIN_DURATION_SECONDS || duration > MAX_DURATION_SECONDS) {
    throw new Error('音频长度必须在 5–120 秒之间');
  }
  if (!fingerprint || !/^\d+(,\d+)*$/.test(fingerprint)) throw new Error('Chromaprint 未生成有效指纹');
  return { duration, fingerprint };
}

export function parseAcoustIdMatches(payload: AcoustIdResponse): MusicRecognitionMatch[] {
  if (payload.status !== 'ok') throw new Error(payload.error?.message || 'AcoustID 查询失败');
  const matches: MusicRecognitionMatch[] = [];
  for (const item of payload.results ?? []) {
    const score = Number(item.score ?? 0);
    for (const recording of item.recordings ?? []) {
      const title = recording.title?.trim();
      const artist = recording.artists?.map((entry) => entry.name?.trim()).filter(Boolean).join(', ');
      if (!title || !artist || !Number.isFinite(score)) continue;
      matches.push({ title, artist, recordingId: recording.id, score });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export async function recognizeMusicWithChromaprint(input: {
  readonly audio: Uint8Array;
  readonly apiKey: string;
  readonly fpcalcPath?: string;
  readonly signal?: AbortSignal;
  readonly threshold?: number;
}): Promise<MusicRecognitionResult> {
  if (input.audio.byteLength < 32_000 || input.audio.byteLength > MAX_AUDIO_BYTES) {
    return { status: 'not-found', reason: '音频数据大小不符合要求（32 KB–12 MiB）' };
  }
  if (!input.apiKey.trim()) {
    return { status: 'engine-error', stage: 'configuration', reason: '未配置 AcoustID 客户端密钥；识曲引擎无法查询曲库' };
  }
  const directory = await mkdtemp(join(tmpdir(), 'bigfish-music-'));
  const file = join(directory, 'sample-audio');
  try {
    await writeFile(file, input.audio);
    let stdout: string;
    try {
      ({ stdout } = await execFileAsync(input.fpcalcPath || process.env.FPCALC_PATH || 'fpcalc', ['-json', file], {
        timeout: 20_000,
        maxBuffer: 2 * 1024 * 1024,
        signal: input.signal,
        windowsHide: true,
      }));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') return { status: 'engine-error', stage: 'fingerprint', reason: '未找到 fpcalc/Chromaprint 可执行文件；请安装识曲指纹组件或配置 FPCALC_PATH' };
      if (code === 'ETIMEDOUT') return { status: 'engine-error', stage: 'fingerprint', reason: '音频指纹计算超时，请缩短录音或检查设备性能' };
      if (code === 'ABORT_ERR' || input.signal?.aborted) throw error;
      return { status: 'engine-error', stage: 'fingerprint', reason: 'Chromaprint 指纹计算失败：' + (error instanceof Error ? error.message : String(error)) };
    }

    let parsed: FingerprintOutput;
    try {
      const raw = JSON.parse(stdout) as { duration?: number; fingerprint?: string };
      parsed = parseFingerprintOutput('DURATION=' + raw.duration + '\nFINGERPRINT=' + (raw.fingerprint ?? ''));
    } catch (error) {
      return { status: 'engine-error', stage: 'fingerprint', reason: 'Chromaprint 输出无效：' + (error instanceof Error ? error.message : String(error)) };
    }

    const query = new URLSearchParams({
      client: input.apiKey,
      duration: String(Math.round(parsed.duration)),
      fingerprint: parsed.fingerprint,
      meta: 'recordings',
      format: 'json',
    });
    let response: Response;
    try {
      response = await fetch('https://api.acoustid.org/v2/lookup?' + query.toString(), {
        signal: input.signal,
        headers: { accept: 'application/json' },
      });
    } catch (error) {
      if (input.signal?.aborted) throw error;
      return { status: 'engine-error', stage: 'catalog', reason: '无法连接 AcoustID 曲库：' + (error instanceof Error ? error.message : String(error)) };
    }
    if (!response.ok) {
      return { status: 'engine-error', stage: 'catalog', reason: 'AcoustID 曲库服务 HTTP ' + response.status };
    }
    let payload: AcoustIdResponse;
    try {
      payload = (await response.json()) as AcoustIdResponse;
    } catch {
      return { status: 'engine-error', stage: 'catalog', reason: 'AcoustID 返回的不是有效 JSON' };
    }
    let matches: MusicRecognitionMatch[];
    try {
      matches = parseAcoustIdMatches(payload);
    } catch (error) {
      return { status: 'engine-error', stage: 'catalog', reason: 'AcoustID 曲库响应异常：' + (error instanceof Error ? error.message : String(error)) };
    }
    if (!matches.length) return { status: 'not-found', reason: '曲库没有匹配结果；不会根据歌词猜测歌曲' };
    const threshold = input.threshold ?? DEFAULT_MATCH_THRESHOLD;
    const first = matches[0];
    const second = matches[1];
    if (first.score < threshold) return { status: 'not-found', reason: '匹配置信度不足' };
    if (second && first.score - second.score < 0.08) {
      return { status: 'ambiguous', alternatives: matches.slice(0, 5) };
    }
    return { status: 'matched', match: first, alternatives: matches.slice(1, 5) };
  } catch (error) {
    if (input.signal?.aborted || (error as NodeJS.ErrnoException)?.code === 'ABORT_ERR') throw error;
    return { status: 'engine-error', stage: 'fingerprint', reason: '识曲处理异常：' + (error instanceof Error ? error.message : String(error)) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
