import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAcoustIdMatches } from './recognition.ts';

describe('BigFish music fingerprint metadata parsing', () => {
  test('returns ranked track and artist matches', () => {
    const matches = parseAcoustIdMatches({
      status: 'ok',
      results: [
        { score: 0.94, recordings: [{ id: 'r1', title: 'Track One', artists: [{ name: 'Artist One' }] }] },
        { score: 0.62, recordings: [{ title: 'Track Two', artists: [{ name: 'Artist Two' }] }] },
      ],
    });
    assert.equal(matches.length, 2);
    assert.equal(matches[0].title, 'Track One');
    assert.equal(matches[0].artist, 'Artist One');
    assert.equal(matches[0].score, 0.94);
  });

  test('does not invent artists for incomplete metadata', () => {
    assert.deepEqual(
      parseAcoustIdMatches({
        status: 'ok',
        results: [{ score: 0.99, recordings: [{ title: 'Unknown artist' }] }],
      }),
      [],
    );
  });

  test('surfaces provider errors', () => {
    assert.throws(
      () =>
        parseAcoustIdMatches({
          status: 'error',
          error: { message: 'invalid client key' },
        }),
      /invalid client key/,
    );
  });
});
