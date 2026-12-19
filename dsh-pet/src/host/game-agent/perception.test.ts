import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { assertActiveConsent, validateAudioChunk, validateVisionFrame, toPerceptionMemory } from './perception.ts';

describe('multimodal perception contracts', () => {
  test('requires explicit unexpired consent', () => {
    assert.throws(
      () =>
        assertActiveConsent({
          sessionId: 's1',
          source: 'microphone',
          granted: false,
          grantedAt: 1,
          expiresAt: Date.now() + 1000,
          localOnly: true,
        }),
      /perception-consent-required/,
    );
  });
  test('validates bounded vision frame dimensions and bytes', () => {
    assert.doesNotThrow(() =>
      validateVisionFrame({
        sessionId: 's1',
        gameId: 'game',
        capturedAt: 10,
        mimeType: 'image/png',
        data: new Uint8Array([1, 2]),
        width: 640,
        height: 360,
      }),
    );
    assert.throws(
      () =>
        validateVisionFrame({
          sessionId: 's1',
          gameId: 'game',
          capturedAt: 10,
          mimeType: 'image/png',
          data: new Uint8Array(),
          width: 640,
          height: 360,
        }),
      /invalid-vision-frame-size/,
    );
  });
  test('validates short audio chunks and blocks cloud mic without separate consent', () => {
    assert.doesNotThrow(() =>
      validateAudioChunk({
        sessionId: 's1',
        capturedAt: 10,
        sampleRate: 16000,
        channels: 1,
        pcm: new Int16Array(1600),
        source: 'microphone',
      }),
    );
    assert.throws(
      () =>
        assertActiveConsent({
          sessionId: 's1',
          source: 'microphone',
          granted: true,
          grantedAt: 1,
          expiresAt: Date.now() + 1000,
          localOnly: false,
        }),
      /cloud-audio-consent-required/,
    );
  });
  test('converts perception output to compact memory metadata', () => {
    const memory = toPerceptionMemory({
      sessionId: 's1',
      gameId: 'game',
      capturedAt: 100,
      scene: 'gameplay',
      entities: [{ label: 'zombie', confidence: 0.9 }],
      summary: 'enemy approaching',
      modelId: 'local-vision-v1',
    });
    assert.equal(memory.modality, 'vision');
    assert.equal(memory.gameId, 'game');
  });
});
