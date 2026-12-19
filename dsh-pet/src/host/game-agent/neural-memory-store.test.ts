import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NeuralMemoryStore } from './neural-memory-store.ts';

const evidence = (confidence = 0.96) => [
  {
    modality: 'vision' as const,
    sourceId: 'selected-window-frame-1',
    observedAt: 100,
    modelId: 'chat-vision',
    confidence,
    summary: 'A moving object approaches from the left.',
  },
  {
    modality: 'text' as const,
    sourceId: 'user-review',
    observedAt: 101,
    modelId: 'user-confirmation',
    confidence,
    summary: 'The player confirmed this observation.',
  },
];

describe('BigFish neural memory persistence', () => {
  test('persists candidate and verified status without storing raw media', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-memory-'));
    const file = join(dir, 'memory.json');
    try {
      const store = new NeuralMemoryStore(file);
      await store.addCandidate({
        id: 'memory-1',
        sessionId: 'session-1',
        topicId: 'game-demo',
        evidence: evidence(),
        now: 100,
      });
      await store.addCandidate({
        id: 'memory-2',
        sessionId: 'session-1',
        topicId: 'game-demo',
        evidence: evidence(0.7),
        now: 110,
      });
      await store.verify('memory-1', 'Confirmed by user against the visible replay.', 120);

      const raw = await readFile(file, 'utf8');
      assert.equal(raw.includes('data:image'), false);
      assert.equal(raw.includes('base64,'), false);

      const restored = new NeuralMemoryStore(file);
      const all = await restored.list({ includeCandidates: true });
      assert.equal(all.length, 2);
      assert.equal(all.find((item) => item.id === 'memory-1')?.status, 'verified');
      assert.equal(all.find((item) => item.id === 'memory-2')?.status, 'candidate');
      assert.deepEqual(
        (await restored.retrieve('game-demo')).map((item) => item.id),
        ['memory-1'],
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('does not verify low-confidence candidates and preserves rejection', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-memory-'));
    const file = join(dir, 'memory.json');
    try {
      const store = new NeuralMemoryStore(file);
      await store.addCandidate({ id: 'low', sessionId: 's', topicId: 'g', evidence: evidence(0.4) });
      await assert.rejects(store.verify('low', 'checked'), /confidence-below-threshold/);
      await store.reject('low', 'Not confirmed by the user.');
      const restored = new NeuralMemoryStore(file);
      assert.equal((await restored.list({ includeCandidates: true }))[0].status, 'rejected');
      assert.equal((await restored.retrieve('g')).length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('rejects corrupted persisted data instead of silently trusting it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-memory-'));
    const file = join(dir, 'memory.json');
    try {
      await writeFile(file, '{broken', 'utf8');
      await assert.rejects(new NeuralMemoryStore(file).load(), /neural-memory-store-corrupt/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
