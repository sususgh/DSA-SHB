/**
 * Browser microphone capture for BigFish auditory mode.
 *
 * Emits five-second mono PCM16 WAV chunks at 16 kHz, matching the host
 * /voice/hear provider contract. It captures the microphone only; system
 * audio requires a separate, explicit desktop/display-capture permission.
 */
import type { AudioChunk, AuditoryCapture } from './continuous-listener.ts';

const TARGET_RATE = 16_000;
const CHUNK_SECONDS = 5;
const MIN_SAMPLES = TARGET_RATE * CHUNK_SECONDS;

function downsample(input: Float32Array, sourceRate: number): Int16Array {
  if (sourceRate <= 0) throw new Error('浏览器音频采样率无效');
  const ratio = sourceRate / TARGET_RATE;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const output = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j] ?? 0;
    const sample = Math.max(-1, Math.min(1, sum / (end - start)));
    output[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  return output;
}

/** Encode mono PCM16 samples as a standards-compliant 16 kHz WAV file. */
export function encodePcm16Wav(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return bytes;
}

/**
 * Create a microphone-only capture adapter. Permission is requested only when
 * start() is called; stop() releases the physical microphone and audio context.
 */
export function createBrowserMicrophoneCapture(options: {
  readonly deviceId?: string;
  readonly chunkSeconds?: number;
} = {}): AuditoryCapture {
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let processor: ScriptProcessorNode | undefined;
  let onChunk: ((chunk: AudioChunk) => void) | undefined;
  let onError: ((error: unknown) => void) | undefined;
  let samples: Float32Array[] = [];
  let sampleCount = 0;
  let stopped = true;
  let capturedSamples = 0;

  const emit = (): void => {
    if (!context || sampleCount === 0 || !onChunk) return;
    const merged = new Float32Array(sampleCount);
    let offset = 0;
    for (const part of samples) {
      merged.set(part, offset);
      offset += part.length;
    }
    const pcm = downsample(merged, context.sampleRate);
    onChunk({
      data: encodePcm16Wav(pcm),
      mediaType: 'audio/wav',
      capturedAt: Date.now(),
      final: true,
    });
    samples = [];
    sampleCount = 0;
  };

  return {
    async start(nextChunk, nextError): Promise<void> {
      if (!stopped) return;
      if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
        throw new Error('当前 DSH 页面不支持麦克风采集，请使用受支持的桌面浏览器');
      }
      stopped = false;
      onChunk = nextChunk;
      onError = nextError;
      samples = [];
      sampleCount = 0;
      capturedSamples = 0;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : {}),
          },
          video: false,
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          stream = undefined;
          return;
        }
        const AudioContextConstructor = globalThis.AudioContext;
        if (!AudioContextConstructor) throw new Error('当前浏览器不支持 Web Audio');
        context = new AudioContextConstructor();
        await context.resume();
        source = context.createMediaStreamSource(stream);
        processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event: AudioProcessingEvent): void => {
          if (stopped) return;
          const channel = event.inputBuffer.getChannelData(0);
          samples.push(new Float32Array(channel));
          sampleCount += channel.length;
          capturedSamples += channel.length;
          const targetSamples = Math.ceil((options.chunkSeconds ?? CHUNK_SECONDS) * context!.sampleRate);
          if (capturedSamples >= targetSamples) {
            emit();
            capturedSamples = 0;
          }
        };
        source.connect(processor);
        // Keep the processing graph alive without audible microphone monitoring.
        const silent = context.createGain();
        silent.gain.value = 0;
        processor.connect(silent);
        silent.connect(context.destination);
      } catch (error) {
        await this.stop();
        onError?.(error);
        throw error;
      }
    },
    async stop(): Promise<void> {
      stopped = true;
      if (processor) {
        processor.onaudioprocess = null;
        processor.disconnect();
      }
      source?.disconnect();
      stream?.getTracks().forEach((track) => track.stop());
      await context?.close().catch(() => undefined);
      processor = undefined;
      source = undefined;
      stream = undefined;
      context = undefined;
      samples = [];
      sampleCount = 0;
      capturedSamples = 0;
      onChunk = undefined;
    },
  };
}
