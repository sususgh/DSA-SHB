/**
 * BigFish singing-provider contract.
 *
 * A singing provider must generate a complete mixed song (lead vocal + melody +
 * accompaniment), not speech/TTS. The host resolves provider credentials and
 * reads bundled reference audio; renderer code never receives credentials.
 *
 * @module dsh-pet/src/host/music/singing
 */

export type BigFishAudioMime = 'audio/wav' | 'audio/mpeg' | 'audio/mp4' | 'audio/ogg' | 'audio/flac';

export interface BigFishVoiceReference {
  /** Bytes read by the host from an approved bundled or user-provided asset. */
  readonly bytes: Uint8Array;
  readonly mediaType: BigFishAudioMime;
  readonly source: 'bundled-asset' | 'user-provided';
  /** Explicitly confirms the reference may be used for voice modeling. */
  readonly authorized: true;
}

export interface BigFishSingingRequest {
  readonly lyrics: string;
  readonly style: string;
  readonly language?: string;
  readonly mood?: string;
  readonly tempoBpm?: number;
  readonly voiceReference: BigFishVoiceReference;
  /** Require a complete mixed master, not an instrumental or speech render. */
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
  generate(request: BigFishSingingRequest, signal?: AbortSignal): Promise<BigFishSingingResult>;
}

/**
 * One independently decodable audio segment for live performance.
 * Providers must emit complete short WAV segments so the desktop player can
 * schedule them without waiting for a full-song render.
 */
export interface BigFishLiveSingingChunk {
  readonly sequence: number;
  readonly audio: Uint8Array;
  readonly mediaType: 'audio/wav';
  readonly durationMs: number;
  readonly hasLeadVocals: true;
  readonly hasAccompaniment: true;
}

/** Streaming provider contract for live singing; ordinary TTS is not compatible. */
export interface BigFishLiveSingingProvider {
  readonly id: string;
  stream(
    request: BigFishSingingRequest,
    signal?: AbortSignal,
  ): AsyncIterable<BigFishLiveSingingChunk>;
}

/** Reject chunks that cannot be independently decoded or are not real vocal music. */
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
  { readonly ok: true; readonly request: BigFishSingingRequest } | { readonly ok: false; readonly reason: string };

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
const MAX_LYRICS_LENGTH = 12_000;

/**
 * Validate a request before handing it to a host-configured singing provider.
 * This intentionally does not fall back to TTS or instrumental-only output.
 */
export function validateBigFishSingingRequest(request: BigFishSingingRequest): BigFishSingingValidation {
  if (!request.lyrics.trim()) return { ok: false, reason: '歌词不能为空' };
  if (request.lyrics.length > MAX_LYRICS_LENGTH) {
    return { ok: false, reason: '歌词过长' };
  }
  if (!request.style.trim()) return { ok: false, reason: '必须指定歌曲风格' };
  if (!request.voiceReference.authorized) {
    return { ok: false, reason: '声音参考素材尚未获得使用授权' };
  }
  if (request.voiceReference.bytes.byteLength === 0) {
    return { ok: false, reason: '声音参考素材为空' };
  }
  if (request.voiceReference.bytes.byteLength > MAX_REFERENCE_BYTES) {
    return { ok: false, reason: '声音参考素材超过 20 MiB 限制' };
  }
  if (
    request.tempoBpm !== undefined &&
    (!Number.isInteger(request.tempoBpm) || request.tempoBpm < 40 || request.tempoBpm > 240)
  ) {
    return { ok: false, reason: '速度必须在 40–240 BPM 之间' };
  }
  return { ok: true, request };
}

/** Reject provider responses that would otherwise be mislabeled as singing. */
export function validateBigFishSingingResult(result: BigFishSingingResult): boolean {
  return (
    result.audio.byteLength > 0 &&
    result.durationMs > 0 &&
    result.hasLeadVocals === true &&
    result.hasMelody === true &&
    result.hasAccompaniment === true
  );
}
