import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateBigFishSingingRequest,
  validateBigFishSingingResult,
  validateBigFishLiveSingingChunk,
  type BigFishSingingRequest,
  type BigFishSingingResult,
} from './singing.ts';

const request: BigFishSingingRequest = {
  lyrics: '原创歌词',
  style: '温暖、轻快的流行歌曲',
  voiceReference: {
    bytes: new Uint8Array([1, 2, 3]),
    mediaType: 'audio/wav',
    source: 'bundled-asset',
    authorized: true,
  },
  output: 'full-song-with-vocals-and-accompaniment',
};

describe('BigFish singing contract', () => {
  test('accepts a complete-song request with a bundled voice reference', () => {
    assert.deepEqual(validateBigFishSingingRequest(request), { ok: true, request });
  });

  test('accepts an original synthetic voice without a reference recording', () => {
    const withoutReference: BigFishSingingRequest = {
      lyrics: request.lyrics,
      style: request.style,
      output: request.output,
    };
    assert.deepEqual(validateBigFishSingingRequest(withoutReference), { ok: true, request: withoutReference });
  });

  test('rejects empty lyrics and missing style', () => {
    assert.equal(validateBigFishSingingRequest({ ...request, lyrics: '  ' }).ok, false);
    assert.equal(validateBigFishSingingRequest({ ...request, style: ' ' }).ok, false);
  });

  test('rejects an empty voice reference and invalid tempo', () => {
    assert.equal(
      validateBigFishSingingRequest({
        ...request,
        voiceReference: {\n          bytes: new Uint8Array(),\n          mediaType: 'audio/wav',\n          source: 'bundled-asset',\n          authorized: true,\n        },
      }).ok,
      false,
    );
    assert.equal(validateBigFishSingingRequest({ ...request, tempoBpm: 300 }).ok, false);
    assert.equal(validateBigFishSingingRequest({ ...request, durationSeconds: 700 }).ok, false);
  });

  test('accepts only a finished vocal + melody + accompaniment render', () => {
    const complete: BigFishSingingResult = {
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/wav',
      durationMs: 180_000,
      hasLeadVocals: true,
      hasMelody: true,
      hasAccompaniment: true,
    };
    assert.equal(validateBigFishSingingResult(complete), true);
    assert.equal(
      validateBigFishSingingResult({ ...complete, hasAccompaniment: false } as unknown as BigFishSingingResult),
      false,
    );
  });
  test('accepts only independently decodable vocal-and-accompaniment WAV chunks', () => {
    const audio = new Uint8Array(48);
    audio.set([82, 73, 70, 70], 0);
    audio.set([87, 65, 86, 69], 8);
    const chunk = {
      sequence: 0,
      audio,
      mediaType: 'audio/wav' as const,
      durationMs: 1200,
      hasLeadVocals: true as const,
      hasAccompaniment: true as const,
    };
    assert.equal(validateBigFishLiveSingingChunk(chunk), true);
    assert.equal(validateBigFishLiveSingingChunk({ ...chunk, hasLeadVocals: false } as never), false);
    assert.equal(validateBigFishLiveSingingChunk({ ...chunk, sequence: -1 }), false);
  });
});
