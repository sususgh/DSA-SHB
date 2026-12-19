import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NeuralMemoryStore } from './neural-memory-store.ts';
import { GameEventLearningWorker } from './learning-worker.ts';

const event = {
  sessionId: 'session-1',
  gameId: 'game-demo',
  kind: 'enemy-seen' as const,
  at: 1000,
  enemyType: 'crawler',
  distance: 25,
  reactionMs: 180,
};

describe('BigFish local structured-event learning worker', () => {
  test('does nothing without a live user consent lease', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learning-'));
    try {
      const memory = new NeuralMemoryStore(join(dir, 'memory.json'));
      const worker = new GameEventLearningWorker(memory, { now: () => 1000 });
      assert.equal(worker.isEnabled(), false);
      assert.equal(await worker.ingest(event), null);
      assert.equal((await memory.list({ includeCandidates: true })).length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('turns validated telemetry into candidate memories, never trusted memories', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learning-'));
    try {
      const memory = new NeuralMemoryStore(join(dir, 'memory.json'));
      const worker = new GameEventLearningWorker(memory, { now: () => 1000 });
      const consent = worker.setConsent(true);
      assert.equal(consent.enabled, true);
      const candidate = await worker.ingest(event);
      assert.equal(candidate?.status, 'candidate');
      assert.equal(candidate?.evidence[0].modality, 'action');
      assert.equal((await memory.retrieve('game-demo')).length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('heartbeat renews a live lease and expiry disables ingestion', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learning-'));
    try {
      let now = 1000;
      const memory = new NeuralMemoryStore(join(dir, 'memory.json'));
      const worker = new GameEventLearningWorker(memory, { leaseMs: 5000, now: () => now });
      worker.setConsent(true);
      now = 4000;
      assert.equal(worker.heartbeat().enabled, true);
      now = 8000;
      assert.equal(worker.isEnabled(), true);
      now = 9001;
      assert.equal(worker.isEnabled(), false);
      assert.equal(await worker.ingest(event), null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('rejects invalid lease durations', () => {
    assert.throws(
      () => new GameEventLearningWorker({} as NeuralMemoryStore, { leaseMs: 10 }),
      /invalid-learning-lease/,
    );
  });
});
