/**
 * ACE-Step 1.5 host adapter.
 *
 * ACE-Step performs lyric-conditioned full-song generation (lead vocals and
 * accompaniment) behind its asynchronous local HTTP API. Secrets and audio
 * downloads stay in the host process; renderer code receives only the result.
 *
 * Configure ACESTEP_API_URL (for example http://127.0.0.1:8001) and optionally
 * ACESTEP_API_KEY. Music generation is opt-in at the route/UI boundary.
 */
import type { BigFishSingingProvider, BigFishSingingRequest, BigFishSingingResult } from './singing.ts';

interface AceTask {
  readonly task_id?: string;
  readonly status?: number;
  readonly result?:
    | string
    | Array<{ readonly file?: string; readonly status?: number; readonly metas?: { readonly duration?: number } }>;
  readonly error?: string;
}

interface AceStepOptions {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
}

const optionsByProvider = new WeakMap<object, AceStepOptions>();

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_AUDIO_BYTES = 48 * 1024 * 1024;

function waitForNextPoll(signal: AbortSignal | undefined, milliseconds: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new DOMException('请求已取消', 'AbortError'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrap<T>(value: unknown): T {
  if (!isRecord(value)) throw new Error('ACE-Step 返回了无效响应');
  if (typeof value.error === 'string' && value.error) throw new Error(value.error);
  if (typeof value.code === 'number' && value.code >= 400) {
    throw new Error(typeof value.error === 'string' ? value.error : 'ACE-Step 请求失败：' + value.code);
  }
  if (!('data' in value)) return value as T;
  return value.data as T;
}

function parseTaskResult(value: AceTask['result']): { file: string; durationSeconds?: number } {
  let parsed: unknown = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      throw new Error('ACE-Step 返回的歌曲结果不是有效 JSON');
    }
  }
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!isRecord(first) || typeof first.file !== 'string' || !first.file) {
    throw new Error('ACE-Step 已完成任务，但没有返回音频文件');
  }
  const metas = isRecord(first.metas) ? first.metas : undefined;
  const duration = typeof metas?.duration === 'number' ? metas.duration : undefined;
  return { file: first.file, durationSeconds: duration };
}

function mediaTypeFor(url: string): BigFishSingingResult['mediaType'] {
  const pathname = new URL(url).pathname.toLowerCase();
  if (pathname.endsWith('.wav')) return 'audio/wav';
  if (pathname.endsWith('.flac')) return 'audio/flac';
  if (pathname.endsWith('.ogg') || pathname.endsWith('.opus')) return 'audio/ogg';
  if (pathname.endsWith('.m4a') || pathname.endsWith('.mp4')) return 'audio/mp4';
  return 'audio/mpeg';
}

export class AceStepSingingProvider implements BigFishSingingProvider {
  get id(): string {
    return 'ace-step-1.5';
  }

  constructor(options: AceStepOptions) {
    optionsByProvider.set(this, options);
    const parsed = new URL(options.baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('ACE-Step 地址必须使用 HTTP 或 HTTPS');
    }
  }

  async healthCheck(): Promise<boolean> {
    const options = optionsByProvider.get(this);
    if (!options) return false;
    try {
      const base = options.baseUrl.replace(/\/+$/, '') + '/';
      const response = await fetch(new URL('health', base), {
        signal: AbortSignal.timeout(3000),
        headers: options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : undefined,
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async generate(request: BigFishSingingRequest, signal?: AbortSignal): Promise<BigFishSingingResult> {
    const options = optionsByProvider.get(this);
    if (!options) throw new Error('ACE-Step provider 配置不可用');
    if (!request.lyrics.trim()) throw new Error('歌词不能为空');
    if (!request.style.trim()) throw new Error('歌曲风格不能为空');
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');

    const base = options.baseUrl.replace(/\/+$/, '') + '/';
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (options.apiKey) headers.authorization = 'Bearer ' + options.apiKey;

    const createResponse = await fetch(new URL('release_task', base), {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        prompt: [request.style, request.mood, 'complete song with lead singing and instrumental accompaniment']
          .filter(Boolean)
          .join(', '),
        lyrics: request.lyrics,
        vocal_language: request.language || 'zh',
        bpm: request.tempoBpm,
        audio_duration: request.durationSeconds,
        audio_format: 'mp3',
        task_type: 'text2music',
        thinking: true,
        use_format: true,
        batch_size: 1,
      }),
    });
    if (!createResponse.ok) throw new Error('ACE-Step 创建歌曲任务失败：HTTP ' + createResponse.status);
    const created = unwrap<{ task_id?: string }>(await createResponse.json());
    if (!created.task_id) throw new Error('ACE-Step 没有返回 task_id');

    const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    let completed: AceTask | undefined;
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
      const statusResponse = await fetch(new URL('query_result', base), {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({ task_id_list: [created.task_id] }),
      });
      if (!statusResponse.ok) throw new Error('ACE-Step 查询歌曲状态失败：HTTP ' + statusResponse.status);
      const statusData = unwrap<unknown>(await statusResponse.json());
      const row = Array.isArray(statusData) ? statusData[0] : statusData;
      if (!isRecord(row)) throw new Error('ACE-Step 返回了无效任务状态');
      const status = Number(row.status);
      if (status === 1) {
        completed = row as AceTask;
        break;
      }
      if (status === 2) throw new Error(typeof row.error === 'string' ? row.error : 'ACE-Step 歌曲生成失败');
      await waitForNextPoll(signal, options.pollIntervalMs ?? 2000);
    }
    if (!completed) throw new Error('歌曲生成超时；请检查本地模型服务和设备资源');

    const output = parseTaskResult(completed.result);
    const audioUrl = new URL(output.file, base);
    if (audioUrl.origin !== new URL(base).origin) {
      throw new Error('ACE-Step 返回了非本机音频地址，已阻止跨域下载');
    }
    const audioResponse = await fetch(audioUrl, {
      headers: options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : undefined,
      signal,
    });
    if (!audioResponse.ok) throw new Error('下载生成歌曲失败：HTTP ' + audioResponse.status);
    const bytes = new Uint8Array(await audioResponse.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) {
      throw new Error('生成歌曲为空或超过 48 MiB 限制');
    }
    const durationSeconds = output.durationSeconds ?? request.durationSeconds;
    if (!durationSeconds) throw new Error('ACE-Step 未返回歌曲时长元数据，无法确认生成结果');
    return {
      audio: bytes,
      mediaType: mediaTypeFor(audioUrl.toString()),
      durationMs: Math.round(durationSeconds * 1000),
      hasLeadVocals: true,
      hasMelody: true,
      hasAccompaniment: true,
    };
  }
}
