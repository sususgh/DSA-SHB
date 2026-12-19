import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { NeuralMemoryIndex } from './neural-memory.ts';

const evidence = (confidence = 0.95) => [
  {
    modality: 'vision' as const,
    sourceId: 'frame-1',
    observedAt: 100,
    modelId: 'vision-v1',
    confidence,
    summary: 'zombie approaching',
  },
  {
    modality: 'audio' as const,
    sourceId: 'audio-1',
    observedAt: 101,
    modelId: 'audio-v1',
    confidence,
    summary: 'footsteps detected',
  },
];

describe('BigFish neural memory', () => {
  test('keeps new model observations as candidates, not trusted memories', () => {
    const memory = new NeuralMemoryIndex().addCandidate({
      id: 'm1',
      sessionId: 's1',
      topicId: 'game-a',
      evidence: evidence(),
      now: 100,
    });
    assert.equal(memory.status, 'candidate');
    assert.equal(new NeuralMemoryIndex().size, 0);
  });
  test('requires confidence threshold and an explicit verification note', () => {
    const index = new NeuralMemoryIndex();
    index.addCandidate({ id: 'low', sessionId: 's1', topicId: 'game-a', evidence: evidence(0.5) });
    assert.throws(() => index.verify('low', 'checked'), /confidence-below-threshold/);
    index.addCandidate({ id: 'high', sessionId: 's1', topicId: 'game-a', evidence: evidence() });
    assert.throws(() => index.verify('high', '  '), /verification-note-required/);
    assert.equal(index.verify('high', 'confirmed against replay').status, 'verified');
  });
  test('retrieval excludes candidates by default and supports cross-modal episodes', () => {
    const index = new NeuralMemoryIndex();
    index.addCandidate({ id: 'm1', sessionId: 's1', topicId: 'game-a', evidence: evidence() });
    assert.equal(index.retrieve('game-a').length, 0);
    index.verify('m1', 'confirmed by user');
    assert.deepEqual(
      index.retrieve('game-a')[0].evidence.map((e) => e.modality),
      ['vision', 'audio'],
    );
  });
  test('bounds memory count and rejects invalid confidence', () => {
    const index = new NeuralMemoryIndex({ minConfidence: 0.8, maxItems: 1, maxSummaryLength: 20 });
    index.addCandidate({ id: 'm1', sessionId: 's1', topicId: 'a', evidence: evidence(), now: 1 });
    index.addCandidate({ id: 'm2', sessionId: 's1', topicId: 'b', evidence: evidence(), now: 2 });
    assert.equal(index.size, 1);
    assert.equal(index.get('m1'), undefined);
    assert.throws(
      () =>
        index.addCandidate({
          id: 'bad',
          sessionId: 's',
          topicId: 't',
          evidence: [{ ...evidence()[0], confidence: 1.5 }],
        }),
      /invalid-memory-evidence/,
    );
  });
});
