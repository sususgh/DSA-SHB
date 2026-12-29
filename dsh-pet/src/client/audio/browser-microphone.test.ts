import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { encodePcm16Wav, measureInputLevel } from './browser-microphone.ts';

describe('encodePcm16Wav', () => {
  test('writes a mono 16 kHz PCM16 RIFF/WAVE header and sample payload', () => {
    const bytes = encodePcm16Wav(new Int16Array([-32768, 0, 32767]));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (start: number, end: number): string =>
      String.fromCharCode(...bytes.subarray(start, end));
    assert.equal(ascii(0, 4), 'RIFF');
    assert.equal(ascii(8, 12), 'WAVE');
    assert.equal(view.getUint16(20, true), 1);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint32(24, true), 16_000);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(view.getUint32(40, true), 6);
    assert.equal(view.getInt16(44, true), -32768);
    assert.equal(view.getInt16(48, true), 32767);
  });
});

describe('measureInputLevel', () => {
  test('returns zero for silent input', () => {
    assert.deepEqual(measureInputLevel(new Float32Array(128)), { rms: 0, peak: 0 });
  });

  test('detects a non-zero microphone signal and its peak', () => {
    const result = measureInputLevel(new Float32Array([0, 0.5, -0.5, 0]));
    assert.equal(result.peak, 0.5);
    assert.ok(result.rms > 0.35 && result.rms < 0.36);
  });
});
