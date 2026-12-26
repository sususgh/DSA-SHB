import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseAcoustIdMatches } from './recognition.ts';

describe('BigFish Chromaprint/AcoustID recognition', () => {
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
