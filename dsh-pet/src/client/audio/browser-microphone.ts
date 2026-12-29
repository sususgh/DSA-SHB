/**
 * Browser microphone capture and live input diagnostics for BigFish auditory mode.
 *
 * Captures microphone input only. Desktop/system audio requires a separate,
 * explicit host capture permission and is deliberately not implied here.
 */
import type { AudioChunk, AuditoryCapture } from './continuous-listener.ts';

const TARGET_RATE = 16_000;
const CHUNK_SECONDS = 5;

export interface MicrophoneDeviceInfo {
  readonly deviceId: string;
  readonly label: string;
  readonly kind: MediaDeviceKind;
}

export interface MicrophoneDiagnostics {
  readonly level: number;
  readonly peak: number;
  readonly hasSignal: boolean;
  readonly muted: boolean;
  readonly deviceLabel: string;
  readonly sampleRate: number;
}

export function measureInputLevel(input: Float32Array): { rms: number; peak: number } {
  if (!input.length) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.abs(input[i] ?? 0);
    sum += sample * sample;
    if (sample > peak) peak = sample;
  }
  return { rms: Math.sqrt(sum / input.length), peak };
}

export async function listMicrophoneDevices(): Promise<readonly MicrophoneDeviceInfo[]> {
  if (!globalThis.navigator?.mediaDevices?.enumerateDevices) {
    throw new Error('当前环境无法枚举音频设备，请在受支持的桌面浏览器中打开 DSH');
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'audioinput')
    .map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || '麦克风 ' + (index + 1) + '（系统未提供设备名称）',
      kind: device.kind,
    }));
}

function permissionError(error: unknown): Error {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new Error('麦克风权限被拒绝或页面不安全。请允许 DSH 使用麦克风，并确认系统隐私设置没有禁用麦克风。');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new Error('没有检测到可用麦克风。请检查笔记本内置麦克风或连接外置麦克风。');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return new Error('麦克风设备无法读取，可能被其他程序占用、驱动异常或硬件故障。请关闭占用麦克风的软件后重试。');
  }
  if (name === 'OverconstrainedError') {
    return new Error('所选麦克风不可用。请重新选择当前连接的输入设备。');
  }
  return new Error(error instanceof Error ? error.message : '无法启动麦克风，请检查设备、权限和驱动。');
}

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

export function createBrowserMicrophoneCapture(options: {
  readonly deviceId?: string;
  readonly chunkSeconds?: number;
  readonly onLevel?: (diagnostics: MicrophoneDiagnostics) => void;
  readonly onDiagnostic?: (message: string) => void;
  readonly noSignalTimeoutMs?: number;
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
  let signalSeen = false;
  let silenceReported = false;
  let noSignalTimer: ReturnType<typeof setTimeout> | undefined;
  let trackEndedHandler: (() => void) | undefined;

  const emit = (): void => {
    if (!context || sampleCount === 0 || !onChunk) return;
    const merged = new Float32Array(sampleCount);
    let offset = 0;
    for (const part of samples) {
      merged.set(part, offset);
      offset += part.length;
    }
    const pcm = downsample(merged, context.sampleRate);
    onChunk({ data: encodePcm16Wav(pcm), mediaType: 'audio/wav', capturedAt: Date.now(), final: true });
    samples = [];
    sampleCount = 0;
  };

  const clearNoSignalTimer = (): void => {
    if (noSignalTimer !== undefined) clearTimeout(noSignalTimer);
    noSignalTimer = undefined;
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
      signalSeen = false;
      silenceReported = false;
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
        const track = stream.getAudioTracks()[0];
        if (!track) throw new Error('麦克风没有提供音频输入轨道');
        const settings = track.getSettings();
        options.onDiagnostic?.('麦克风已连接：' + (track.label || settings.deviceId || '默认输入设备'));
        trackEndedHandler = (): void => {
          if (!stopped) onError?.(new Error('麦克风连接已中断或设备被系统关闭，请检查输入设备后重新启动听觉神经。'));
        };
        track.addEventListener('ended', trackEndedHandler);
        if (track.muted) options.onDiagnostic?.('麦克风当前被系统静音，请检查笔记本麦克风静音键和系统输入设置。');

        const AudioContextConstructor = globalThis.AudioContext;
        if (!AudioContextConstructor) throw new Error('当前浏览器不支持 Web Audio');
        context = new AudioContextConstructor();
        await context.resume();
        if (context.state !== 'running') throw new Error('音频处理器未启动，请检查浏览器音频权限');
        source = context.createMediaStreamSource(stream);
        processor = context.createScriptProcessor(4096, 1, 1);
        noSignalTimer = setTimeout(() => {
          if (!stopped && !signalSeen) {
            options.onDiagnostic?.('已连接麦克风，但暂未检测到有效声音输入。请对着麦克风说话，并检查系统输入音量、静音键和设备选择。');
          }
        }, options.noSignalTimeoutMs ?? 2500);
        processor.onaudioprocess = (event: AudioProcessingEvent): void => {
          if (stopped) return;
          const channel = event.inputBuffer.getChannelData(0);
          const { rms, peak } = measureInputLevel(channel);
          const hasSignal = rms >= 0.008 || peak >= 0.025;
          if (hasSignal) {
            signalSeen = true;
            silenceReported = false;
            clearNoSignalTimer();
          } else if (signalSeen && !silenceReported) {
            silenceReported = true;
          }
          options.onLevel?.({
            level: Math.min(1, rms * 8),
            peak: Math.min(1, peak),
            hasSignal,
            muted: Boolean(track.muted),
            deviceLabel: track.label || '默认麦克风',
            sampleRate: context?.sampleRate ?? 0,
          });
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
        const silent = context.createGain();
        silent.gain.value = 0;
        processor.connect(silent);
        silent.connect(context.destination);
      } catch (error) {
        await this.stop();
        const mapped = permissionError(error);
        onError?.(mapped);
        throw mapped;
      }
    },
    async stop(): Promise<void> {
      stopped = true;
      clearNoSignalTimer();
      const track = stream?.getAudioTracks()[0];
      if (track && trackEndedHandler) track.removeEventListener('ended', trackEndedHandler);
      trackEndedHandler = undefined;
      if (processor) {
        processor.onaudioprocess = null;
        processor.disconnect();
      }
      source?.disconnect();
      stream?.getTracks().forEach((item) => item.stop());
      await context?.close().catch(() => undefined);
      processor = undefined;
      source = undefined;
      stream = undefined;
      context = undefined;
      samples = [];
      sampleCount = 0;
      capturedSamples = 0;
      onChunk = undefined;
      onError = undefined;
    },
  };
}
