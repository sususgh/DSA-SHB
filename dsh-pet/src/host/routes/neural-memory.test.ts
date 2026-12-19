import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NeuralMemoryStore } from '../game-agent/neural-memory-store.ts';
import { handleNeuralMemoryRoutes } from './neural-memory.ts';
import type { RouteResult } from '../http.ts';
import type { PetRouteDeps, RouteInput } from './types.ts';

function asRecord(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function jsonObject(result: RouteResult | undefined): Record<string, unknown> {
  assert.ok(result);
  assert.equal(result.kind, 'json');
  if (result.kind !== 'json') throw new Error('expected-json-route-result');
  return asRecord(result.obj);
}

const evidence = [
  {
    modality: 'vision' as const,
    sourceId: 'frame-1',
    observedAt: 100,
    modelId: 'vision-chat',
    confidence: 0.96,
    summary: 'A moving object is visible.',
  },
];

describe('BigFish neural memory routes', () => {
  test('candidate creation requires explicit verification before trusted retrieval', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-memory-route-'));
    try {
      const neuralMemory = new NeuralMemoryStore(join(dir, 'memory.json'));
      const deps = { neuralMemory, log: { warn() {} } } as unknown as PetRouteDeps;
      const call = (rest: string, method: string, body?: string, query = '') => {
        const input: RouteInput = {
          url: new URL('http://localhost/dsh-pet-7340/' + rest + query),
          rest,
          method,
          body,
        };
        return handleNeuralMemoryRoutes(deps, input);
      };

      const created = await call(
        'neural-memory/candidates',
        'POST',
        JSON.stringify({
          id: 'm1',
          sessionId: 's1',
          topicId: 'game-1',
          evidence,
        }),
      );
      assert.equal(created?.kind, 'json');
      assert.equal(asRecord(jsonObject(created).memory).status, 'candidate');

      const hidden = await call('neural-memory', 'GET');
      assert.equal((jsonObject(hidden).memories as unknown[]).length, 0);

      const verified = await call(
        'neural-memory/verify',
        'POST',
        JSON.stringify({
          id: 'm1',
          note: 'Checked by the user against the game replay.',
        }),
      );
      assert.equal(asRecord(jsonObject(verified).memory).status, 'verified');

      const visible = await call('neural-memory', 'GET');
      assert.equal((jsonObject(visible).memories as unknown[]).length, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('rejects invalid candidate payloads with a business validation response', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-memory-route-'));
    try {
      const deps = {
        neuralMemory: new NeuralMemoryStore(join(dir, 'memory.json')),
        log: { warn() {} },
      } as unknown as PetRouteDeps;
      const result = await handleNeuralMemoryRoutes(deps, {
        url: new URL('http://localhost/dsh-pet-7340/neural-memory/candidates'),
        rest: 'neural-memory/candidates',
        method: 'POST',
        body: JSON.stringify({ id: '', sessionId: 's', topicId: 'g', evidence }),
      });
      assert.equal(result?.kind, 'json');
      assert.ok(result);
      assert.equal(result.kind, 'json');
      assert.equal(result.status, 200);
      assert.equal(jsonObject(result).reason, 'bad-request');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
