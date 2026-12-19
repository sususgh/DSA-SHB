import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameLearningStore } from '../game-agent/game-learning.ts';
import { GameEventLearningWorker } from '../game-agent/learning-worker.ts';
import { NeuralMemoryStore } from '../game-agent/neural-memory-store.ts';
import { handleGameLearningRoutes } from './game-learning.ts';
import type { PetRouteDeps, RouteInput } from './types.ts';

describe('BigFish background learning consent route', () => {
  test('only turns validated game telemetry into candidates during a live consent lease', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learning-route-'));
    try {
      const neuralMemory = new NeuralMemoryStore(join(dir, 'memory.json'));
      const gameLearning = new GameLearningStore(join(dir, 'game-learning.json'));
      const learningWorker = new GameEventLearningWorker(neuralMemory);
      const deps = {
        neuralMemory,
        gameLearning,
        learningWorker,
        log: { warn() {} },
      } as unknown as PetRouteDeps;
      const call = (rest: string, method: string, body?: string) => {
        const input: RouteInput = {
          url: new URL('http://localhost/dsh-pet-7340/' + rest),
          rest,
          method,
          body,
        };
        return handleGameLearningRoutes(deps, input);
      };

      const enabled = await call('learning-consent', 'POST', JSON.stringify({ enabled: true }));
      assert.equal((enabled as any).obj.consent.enabled, true);

      const event = {
        sessionId: 'session-1',
        gameId: 'game-demo',
        kind: 'enemy-seen',
        enemyType: 'crawler',
        distance: 18,
        reactionMs: 200,
      };
      const recorded = await call('game-learning/events', 'POST', JSON.stringify({ event }));
      assert.equal((recorded as any).obj.stats.gameId, 'game-demo');
      assert.equal((recorded as any).obj.memoryCandidate.status, 'candidate');

      const disabled = await call('learning-consent', 'POST', JSON.stringify({ enabled: false }));
      assert.equal((disabled as any).obj.consent.enabled, false);
      const second = await call('game-learning/events', 'POST', JSON.stringify({
        event: { ...event, kind: 'miss', at: Date.now() },
      }));
      assert.equal((second as any).obj.memoryCandidate, null);
      assert.equal((await neuralMemory.list({ includeCandidates: true })).length, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('consent endpoint rejects non-boolean values', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learning-route-'));
    try {
      const deps = {
        gameLearning: new GameLearningStore(join(dir, 'game-learning.json')),
        learningWorker: new GameEventLearningWorker(new NeuralMemoryStore(join(dir, 'memory.json'))),
        log: { warn() {} },
      } as unknown as PetRouteDeps;
      const result = await handleGameLearningRoutes(deps, {
        url: new URL('http://localhost/dsh-pet-7340/learning-consent'),
        rest: 'learning-consent',
        method: 'POST',
        body: JSON.stringify({ enabled: 'yes' }),
      });
      assert.equal((result as any).status, 400);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
