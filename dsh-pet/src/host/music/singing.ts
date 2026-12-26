/**
 * BigFish singing-provider contract.
 *
 * A provider must return a complete mixed song (lead vocal + melody +
 * accompaniment), never speech/TTS or an instrumental-only render.
 * A voice reference is optional: the default is an original synthetic voice.
 * Any supplied reference must be explicitly authorized by its owner.
 *
 * @module dsh-pet/src/host/music/singing
 */
export type BigFishAudioMime = 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/flac';

export interface BigFishVoiceReference {
  readonly bytes: Uint8Array;
  readonly mediaType: BigFishAudioMime;
  readonly source: 'bundled-asset' | 'user-provided';
  readonly authorized: true;
}

export interface BigFishSingingRequest {
  readonly lyrics: string;
  readonly style: string;
  readonly language?: string;
  readonly mood?: string;
  readonly tempoBpm?: number;
  readonly durationSeconds?: number;
  readonly voiceReference?: BigFishVoiceReference;
  readonly output: 'full-song-with-vocals-and-accompaniment';
}

export interface BigFishSingingResult {
  readonly audio: Uint8Array;
  readonly mediaType: BigFishAudioMime;
  readonly durationMs: number;
  readonly hasLeadVocals: true;
  readonly hasMelody: true;
  readonly hasAccompaniment: true;
}

export interface BigFishSingingProvider {
  readonly id: string;
  healthCheck?(): Promise<boolean>;
  generate(request: BigFishSingingRequest, signal?: AbortSignal): Promise<BigFishSingingResult>;
}

export interface BigFishLiveSingingChunk {
  readonly sequence: number;
  readonly audio: Uint8Array;
  readonly mediaType: 'audio/wav';
  readonly durationMs: number;
  readonly hasLeadVocals: true;
  readonly hasAccompaniment: true;
}

export interface BigFishLiveSingingProvider {
  readonly id: string;
  stream(request: BigFishSingingRequest, signal?: AbortSignal): AsyncIterable<BigFishLiveSingingChunk>;
}

export function validateBigFishLiveSingingChunk(chunk: BigFishLiveSingingChunk): boolean {
  const bytes = chunk.audio;
  return (
    Number.isSafeInteger(chunk.sequence) &&
    chunk.sequence >= 0 &&
    chunk.mediaType === 'audio/wav' &&
    bytes.byteLength > 44 &&
    chunk.durationMs > 0 &&
    chunk.durationMs <= 30_000 &&
    chunk.hasLeadVocals === true &&
    chunk.hasAccompaniment === true &&
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WAVE'
  );
}

export type BigFishSingingValidation =
  | { readonly ok: true; readonly request: BigFishSingingRequest }
  | { readonly ok: false; readonly reason: string };

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
const MAX_LYRICS_LENGTH = 12_000;

export function validateBigFishSingingRequest(request: BigFishSingingRequest): BigFishSingingValidation {
  if (!request.lyrics.trim()) return { ok: false, reason: '歌词不能为空' };
  if (request.lyrics.length > MAX_LYRICS_LENGTH) return { ok: false, reason: '歌词过长' };
  if (!request.style.trim()) return { ok: false, reason: '必须指定歌曲风格' };
  if (request.voiceReference) {
    if (!request.voiceReference.authorized) return { ok: false, reason: '声音参考素材尚未获得使用授权' };
    if (request.voiceReference.bytes.byteLength === 0) return { ok: false, reason: '声音参考素材为空' };
    if (request.voiceReference.bytes.byteLength > MAX_REFERENCE_BYTES) {
      return { ok: false, reason: '声音参考素材超过 20 MiB 限制' };
    }
  }
  if (
    request.tempoBpm !== undefined &&
    (!Number.isInteger(request.tempoBpm) || request.tempoBpm < 40 || request.tempoBpm > 240)
  ) {
    return { ok: false, reason: '速度必须在 40–240 BPM 之间' };
  }
  if (
    request.durationSeconds !== undefined &&
    (!Number.isFinite(request.durationSeconds) || request.durationSeconds < 10 || request.durationSeconds > 600)
  ) {
    return { ok: false, reason: '歌曲时长必须在 10–600 秒之间' };
  }
  return { ok: true, request };
}

export function validateBigFishSingingResult(result: BigFishSingingResult): boolean {
  return (
    result.audio.byteLength > 0 &&
    result.durationMs > 0 &&
    result.hasLeadVocals === true &&
    result.hasMelody === true &&
    result.hasAccompaniment === true
  );
}
