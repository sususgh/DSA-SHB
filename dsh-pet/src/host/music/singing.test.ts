import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateBigFishSingingRequest,
  validateBigFishSingingResult,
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

  test('rejects empty lyrics and missing style', () => {
    assert.equal(
      validateBigFishSingingRequest({ ...request, lyrics: '  ' }).ok,
      false,
    );
    assert.equal(
      validateBigFishSingingRequest({ ...request, style: ' ' }).ok,
      false,
    );
  });

  test('rejects an empty voice reference and invalid tempo', () => {
    assert.equal(
      validateBigFishSingingRequest({
        ...request,
        voiceReference: { ...request.voiceReference, bytes: new Uint8Array() },
      }).ok,
      false,
    );
    assert.equal(
      validateBigFishSingingRequest({ ...request, tempoBpm: 300 }).ok,
      false,
    );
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
});
