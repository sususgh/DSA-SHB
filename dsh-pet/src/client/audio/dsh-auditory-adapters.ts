/**
 * Browser-side transport for the existing SHB host routes.
 *
 * ASR, DSH-native session ingress, event polling and TTS all reuse the
 * already-configured host services. No second model API or API key is created.
 */
import { ROUTE_PATH } from '../../shared/constants.ts';
import type { AudioChunk, AuditoryAdapters } from './continuous-listener.ts';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const stride = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += stride) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + stride)));
  }
  return btoa(binary);
}

async function jsonResponse(response: Response, route: string): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== 'object') {
    const message = (body as { message?: unknown } | null)?.message;
    throw new Error(typeof message === 'string' ? message : route + ' HTTP ' + response.status);
  }
  const record = body as Record<string, unknown>;
  if (record.ok !== true) throw new Error(typeof record.message === 'string' ? record.message : route + ' 请求失败');
  return record;
}

/** Build adapters for /voice/hear, /bigfish/chat, /bigfish/events and /voice/speak. */
export function createDshAuditoryAdapters(options: {
  readonly onState?: AuditoryAdapters['onState'];
  readonly pollIntervalMs?: number;
} = {}): Omit<AuditoryAdapters, 'capture'> {
  return {
    onState: options.onState,
    async transcribe(chunk: AudioChunk, signal: AbortSignal): Promise<string> {
      const response = await fetch(ROUTE_PATH + '/voice/hear', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ audio: toBase64(chunk.data) }),
        signal,
      });
      const body = await jsonResponse(response, '/voice/hear');
      if (typeof body.text !== 'string') throw new Error('/voice/hear 没有返回识别文字');
      return body.text;
    },
    async sendToDsh(text: string, signal: AbortSignal): Promise<void> {
      const response = await fetch(ROUTE_PATH + '/bigfish/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
        signal,
      });
      await jsonResponse(response, '/bigfish/chat');
    },
    subscribeReplies(onReply, onError): () => void {
      let stopped = false;
      let cursor = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let polling = false;
      const poll = async (): Promise<void> => {
        if (stopped || polling) return;
        polling = true;
        try {
          const response = await fetch(ROUTE_PATH + '/bigfish/events?after=' + cursor, {
            cache: 'no-store',
          });
          const body = await jsonResponse(response, '/bigfish/events');
          if (stopped) return;
          const events = Array.isArray(body.events) ? body.events : [];
          for (const item of events) {
            if (!item || typeof item !== 'object') continue;
            const event = item as { id?: unknown; role?: unknown; text?: unknown };
            if (typeof event.id === 'number' && Number.isSafeInteger(event.id)) cursor = Math.max(cursor, event.id);
            if (event.role === 'assistant' && typeof event.text === 'string' && event.text.trim()) {
              onReply(event.text);
            }
          }
        } catch (error) {
          if (!stopped) onError(error);
        } finally {
          polling = false;
          if (!stopped) timer = setTimeout(() => void poll(), options.pollIntervalMs ?? 900);
        }
      };
      // Bootstrap the cursor from current events so old replies are not spoken on activation.
      void (async () => {
        try {
          const response = await fetch(ROUTE_PATH + '/bigfish/events?after=0', { cache: 'no-store' });
          const body = await jsonResponse(response, '/bigfish/events');
          for (const item of Array.isArray(body.events) ? body.events : []) {
            if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'number') {
              cursor = Math.max(cursor, (item as { id: number }).id);
            }
          }
        } catch (error) {
          if (!stopped) onError(error);
        } finally {
          if (!stopped) void poll();
        }
      })();
      return () => {
        stopped = true;
        if (timer !== undefined) clearTimeout(timer);
      };
    },
    async speak(text: string, signal: AbortSignal): Promise<void> {
      const response = await fetch(ROUTE_PATH + '/voice/speak', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 500) }),
        signal,
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message = (body as { message?: unknown } | null)?.message;
        throw new Error(typeof message === 'string' ? message : '/voice/speak HTTP ' + response.status);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      try {
        const audio = new Audio(url);
        await new Promise<void>((resolve, reject) => {
          const cleanup = (): void => {
            audio.removeEventListener('ended', ended);
            audio.removeEventListener('error', failed);
            signal.removeEventListener('abort', aborted);
          };
          const ended = (): void => { cleanup(); resolve(); };
          const failed = (): void => { cleanup(); reject(new Error('大肥鱼语音播放失败，请检查系统音频输出设备')); };
          const aborted = (): void => { cleanup(); audio.pause(); reject(new DOMException('Aborted', 'AbortError')); };
          audio.addEventListener('ended', ended, { once: true });
          audio.addEventListener('error', failed, { once: true });
          signal.addEventListener('abort', aborted, { once: true });
          void audio.play().catch((error: unknown) => { cleanup(); reject(error); });
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    },
  };
}
