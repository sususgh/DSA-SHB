import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseAcoustIdMatches, parseFingerprintOutput } from './recognition.ts';

describe('BigFish Chromaprint/AcoustID recognition', () => {
  test('parses fpcalc JSON fields after conversion to line format', () => {
    const parsed = parseFingerprintOutput('DURATION=42\nFINGERPRINT=123,456,789');
    assert.equal(parsed.duration, 42);
    assert.equal(parsed.fingerprint, '123,456,789');
  });

  test('accepts a five-second clip from continuous listening windows', () => {\n    const parsed = parseFingerprintOutput('DURATION=5\\nFINGERPRINT=123,456');\n    assert.equal(parsed.duration, 5);\n  });\n\n  test('rejects malformed or out-of-range fingerprints', () => {
    assert.throws(() => parseFingerprintOutput('DURATION=2\nFINGERPRINT=123'), /8–120/);
    assert.throws(() => parseFingerprintOutput('DURATION=20\nFINGERPRINT=not-a-fingerprint'), /未生成有效指纹/);
  });
  test('extracts ranked recording metadata and confidence', () => {
    const matches = parseAcoustIdMatches({
      status: 'ok',
      results: [
        { score: 0.91, recordings: [{ id: 'recording-1', title: 'Song A', artists: [{ name: 'Artist A' }] }] },
        { score: 0.63, recordings: [{ title: 'Song B', artists: [{ name: 'Artist B' }] }] },
      ],
    });
    assert.equal(matches.length, 2);
    assert.equal(matches[0].title, 'Song A');
    assert.equal(matches[0].artist, 'Artist A');
    assert.equal(matches[0].score, 0.91);
  });

  test('ignores incomplete database records instead of guessing', () => {
    const matches = parseAcoustIdMatches({
      status: 'ok',
      results: [{ score: 0.99, recordings: [{ title: 'Unknown artist' }] }],
    });
    assert.deepEqual(matches, []);
  });

  test('reports AcoustID API errors', () => {
    assert.throws(() => parseAcoustIdMatches({ status: 'error', error: { message: 'invalid key' } }), /invalid key/);
  });
});
