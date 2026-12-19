/**
 * BigFish multimodal perception contracts.
 *
 * This module defines the boundary between OS capture adapters and perception models.
 * It does not pretend a model is installed: Windows capture, OCR/object detection,
 * ASR, VAD and model inference are supplied by separately tested adapters.
 */
export type PerceptionModality = 'vision' | 'audio';
export type PerceptionSource = 'selected-game-window' | 'microphone' | 'system-audio';

export interface PerceptionConsent {
  readonly sessionId: string;
  readonly source: PerceptionSource;
  readonly granted: boolean;
  readonly grantedAt: number;
  readonly expiresAt: number;
  readonly localOnly: boolean;
}

export interface VisionFrame {
  readonly sessionId: string;
  readonly gameId: string;
  readonly capturedAt: number;
  readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface VisionObservation {
  readonly sessionId: string;
  readonly gameId: string;
  readonly capturedAt: number;
  readonly scene: 'gameplay' | 'menu' | 'loading' | 'unknown';
  readonly entities: readonly {
    readonly label: string;
    readonly confidence: number;
    readonly box?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
    readonly relation?: 'approaching' | 'retreating' | 'stationary' | 'unknown';
  }[];
  readonly hud?: {
    readonly health?: number;
    readonly ammo?: number;
    readonly score?: number;
  };
  readonly summary: string;
  readonly modelId: string;
}

export interface AudioChunk {
  readonly sessionId: string;
  readonly capturedAt: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly pcm: Int16Array;
  readonly source: 'microphone' | 'system-audio';
}

export interface AudioObservation {
  readonly sessionId: string;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly transcript: string;
  readonly language?: string;
  readonly speakerCount?: number;
  readonly soundEvents: readonly {
    readonly label: 'gunshot' | 'explosion' | 'footstep' | 'voice' | 'alarm' | 'music' | 'unknown';
    readonly confidence: number;
  }[];
  readonly modelId: string;
}

export interface PerceptionAdapter<Input, Output> {
  readonly modality: PerceptionModality;
  readonly modelId: string;
  analyze(input: Input, consent: PerceptionConsent): Promise<Output>;
}

export function assertActiveConsent(consent: PerceptionConsent, now = Date.now()): void {
  if (!consent.granted) throw new Error('perception-consent-required');
  if (!consent.sessionId.trim()) throw new Error('perception-session-required');
  if (!Number.isFinite(consent.expiresAt) || consent.expiresAt <= now) {
    throw new Error('perception-consent-expired');
  }
  if (!consent.localOnly && consent.source === 'microphone') {
    // Cloud audio is a separate explicit permission and is not implied by mic capture.
    throw new Error('cloud-audio-consent-required');
  }
}

export function validateVisionFrame(frame: VisionFrame): void {
  if (!frame.sessionId || !frame.gameId) throw new Error('invalid-vision-session');
  if (!(frame.data instanceof Uint8Array) || frame.data.byteLength === 0 || frame.data.byteLength > 8 * 1024 * 1024) {
    throw new Error('invalid-vision-frame-size');
  }
  if (
    !Number.isInteger(frame.width) ||
    !Number.isInteger(frame.height) ||
    frame.width < 1 ||
    frame.height < 1 ||
    frame.width > 3840 ||
    frame.height > 2160
  ) {
    throw new Error('invalid-vision-frame-dimensions');
  }
}

export function validateAudioChunk(chunk: AudioChunk): void {
  if (!chunk.sessionId) throw new Error('invalid-audio-session');
  if (![16000, 24000, 44100, 48000].includes(chunk.sampleRate)) throw new Error('unsupported-audio-sample-rate');
  if (![1, 2].includes(chunk.channels)) throw new Error('unsupported-audio-channel-count');
  if (
    !(chunk.pcm instanceof Int16Array) ||
    chunk.pcm.length === 0 ||
    chunk.pcm.length > chunk.sampleRate * chunk.channels * 5
  ) {
    throw new Error('invalid-audio-chunk-duration');
  }
}

/** Compact verified observations for learning; raw media is not retained by this contract. */
export function toPerceptionMemory(observation: VisionObservation | AudioObservation): Record<string, unknown> {
  if ('entities' in observation) {
    return {
      modality: 'vision',
      sessionId: observation.sessionId,
      gameId: observation.gameId,
      observedAt: observation.capturedAt,
      scene: observation.scene,
      entities: observation.entities,
      hud: observation.hud ?? null,
      summary: observation.summary.slice(0, 1000),
      modelId: observation.modelId,
    };
  }
  return {
    modality: 'audio',
    sessionId: observation.sessionId,
    observedAt: observation.startedAt,
    endedAt: observation.endedAt,
    transcript: observation.transcript.slice(0, 2000),
    language: observation.language ?? null,
    soundEvents: observation.soundEvents,
    modelId: observation.modelId,
  };
}
