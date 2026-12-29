/**
 * Continuous BigFish auditory session orchestration.
 *
 * Capture and platform transports are injected so the controller can be tested without
 * browser permission prompts or a running DSH desktop host. The UI/host adapter must
 * provide real MediaStream capture and the existing DSH routes.
 */

export type AuditoryState =
  | 'idle'
  | 'requesting-permission'
  | 'listening'
  | 'processing'
  | 'waiting-for-dsh'
  | 'speaking'
  | 'paused'
  | 'error';

export interface AudioChunk {
  readonly data: Uint8Array;
  readonly mediaType: string;
  readonly capturedAt: number;
  readonly final?: boolean;
}

export interface AuditoryCapture {
  start(onChunk: (chunk: AudioChunk) => void, onError: (error: unknown) => void): Promise<void>;
  stop(): Promise<void> | void;
}

export interface AuditoryAdapters {
  readonly capture: AuditoryCapture;
  /** Calls the configured ASR provider through the existing /voice/hear route. */
  transcribe(chunk: AudioChunk, signal: AbortSignal): Promise<string>;
  /** Sends recognized evidence to the existing DSH desktop conversation ingress. */
  sendToDsh(text: string, signal: AbortSignal): Promise<void>;
  /** Receives assistant replies from the DSH session/event feed. */
  subscribeReplies(onReply: (text: string) => void, onError: (error: unknown) => void): () => void;
  /** Uses the existing /voice/speak route. */
  speak(text: string, signal: AbortSignal): Promise<void>;
  readonly onState?: (state: AuditoryState, detail?: string) => void;
}

export interface ContinuousAuditorySession {
  start(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  getState(): AuditoryState;
}

const MAX_PENDING_CHUNKS = 3;
const DUPLICATE_WINDOW_MS = 12_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Create a continuous, explicitly activated auditory session.
 *
 * Audio chunks are processed serially with a small bounded queue. Final transcripts
 * are de-duplicated before they enter the DSH session. Capture is paused during TTS
 * to avoid the assistant hearing its own voice and creating an echo loop.
 */
export function createContinuousAuditorySession(adapters: AuditoryAdapters): ContinuousAuditorySession {
  let state: AuditoryState = 'idle';
  let active = false;
  let paused = false;
  let processing = false;
  let disposed = false;
  let lastError: string | undefined;
  let aborter: AbortController | undefined;
  let unsubscribe: (() => void) | undefined;
  const queue: AudioChunk[] = [];
  const recent = new Map<string, number>();

  const setState = (next: AuditoryState, detail?: string): void => {
    state = next;
    adapters.onState?.(next, detail);
  };

  const clearQueue = (): void => {
    queue.splice(0, queue.length);
  };

  const processQueue = async (): Promise<void> => {
    if (processing || !active || paused || disposed) return;
    processing = true;
    try {
      while (queue.length && active && !paused && !disposed) {
        const chunk = queue.shift();
        if (!chunk) continue;
        const signal = aborter?.signal;
        if (!signal || signal.aborted) break;
        setState('processing');
        let transcript: string;
        try {
          transcript = (await adapters.transcribe(chunk, signal)).trim();
        } catch (error) {
          if (!signal.aborted) {
            lastError = '语音识别失败：' + messageOf(error);
            setState('error', lastError);
          }
          continue;
        }
        if (!transcript || !chunk.final) continue;
        lastError = undefined;
        const now = Date.now();
        for (const [value, at] of recent) if (now - at > DUPLICATE_WINDOW_MS) recent.delete(value);
        if (recent.has(transcript)) continue;
        recent.set(transcript, now);
        setState('waiting-for-dsh', transcript);
        try {
          await adapters.sendToDsh(transcript, signal);
        } catch (error) {
          if (!signal.aborted) {
            lastError = '发送到 DSH 失败：' + messageOf(error);
            setState('error', lastError);
          }
        }
      }
    } finally {
      processing = false;
      if (active && !paused && !disposed) {
        if (lastError) setState('error', lastError);
        else setState('listening');
      }
      if (queue.length && active && !paused && !disposed) void processQueue();
    }
  };

  const onChunk = (chunk: AudioChunk): void => {
    if (!active || paused || disposed || !chunk.data.byteLength) return;
    if (queue.length >= MAX_PENDING_CHUNKS) {
      // Drop the oldest stale chunk rather than allowing unbounded memory growth.
      queue.shift();
      setState('listening', '音频处理繁忙，已丢弃一段过期音频');
    }
    queue.push(chunk);
    void processQueue();
  };

  const onReply = async (text: string): Promise<void> => {
    const reply = text.trim();
    if (!active || paused || disposed || !reply) return;
    try {
      await adapters.capture.stop();
      setState('speaking', reply);
      const signal = aborter?.signal;
      if (signal && !signal.aborted) await adapters.speak(reply, signal);
    } catch (error) {
      if (!aborter?.signal.aborted) {
        lastError = '语音播报失败：' + messageOf(error);
        setState('error', lastError);
      }
    } finally {
      if (active && !paused && !disposed) {
        try {
          await adapters.capture.start(onChunk, onCaptureError);
          if (lastError) setState('error', lastError);
          else setState('listening');
        } catch (error) {
          lastError = '恢复听觉采集失败：' + messageOf(error);
          setState('error', lastError);
        }
      }
    }
  };

  const onCaptureError = (error: unknown): void => {
    if (!active || disposed) return;
    lastError = '听觉设备异常：' + messageOf(error);
    setState('error', lastError);
  };

  return {
    async start(): Promise<void> {
      if (active || disposed) return;
      active = true;
      paused = false;
      lastError = undefined;
      aborter = new AbortController();
      setState('requesting-permission');
      try {
        unsubscribe = adapters.subscribeReplies((text) => void onReply(text), onCaptureError);
        await adapters.capture.start(onChunk, onCaptureError);
        if (!active || disposed) {
          await adapters.capture.stop();
          return;
        }
        setState('listening');
      } catch (error) {
        active = false;
        lastError = '无法启动听觉神经：' + messageOf(error);
        unsubscribe?.();
        unsubscribe = undefined;
        setState('error', lastError);
      }
    },
    async pause(): Promise<void> {
      if (!active || paused || disposed) return;
      paused = true;
      clearQueue();
      await adapters.capture.stop();
      setState('paused');
    },
    async resume(): Promise<void> {
      if (!active || !paused || disposed) return;
      paused = false;
      lastError = undefined;
      try {
        await adapters.capture.start(onChunk, onCaptureError);
        setState('listening');
      } catch (error) {
        paused = true;
        lastError = '无法恢复听觉神经：' + messageOf(error);
        setState('error', lastError);
      }
    },
    async stop(): Promise<void> {
      if (disposed) return;
      active = false;
      paused = false;
      lastError = undefined;
      aborter?.abort();
      aborter = undefined;
      clearQueue();
      unsubscribe?.();
      unsubscribe = undefined;
      await adapters.capture.stop();
      setState('idle');
    },
    getState: () => state,
  };
}
