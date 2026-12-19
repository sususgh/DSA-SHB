import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { GameLearningStore, mayUseCloudAnalysis } from './game-learning.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('GameLearningStore', () => {
  test('aggregates compact outcomes and persists across instances', async () => {
    const root = await mkdtemp(join(tmpdir(), 'bigfish-learning-'));
    roots.push(root);
    const file = join(root, 'memory', 'game-learning.json');
    const store = new GameLearningStore(file);
    await store.record({ sessionId: 's1', gameId: 'game-a', kind: 'shot', at: 10 });
    await store.record({ sessionId: 's1', gameId: 'game-a', kind: 'hit', reactionMs: 250, at: 11 });
    const first = await store.record({
      sessionId: 's2',
      gameId: 'game-a',
      kind: 'enemy-seen',
      enemyType: 'zombie',
      at: 12,
    });
    assert.equal(first.sessions, 2);
    assert.equal(first.shots, 1);
    assert.equal(first.hits, 1);
    assert.equal(first.accuracy, 1);
    assert.equal(first.averageReactionMs, 250);
    assert.equal(first.enemies.zombie, 1);
    const restored = new GameLearningStore(file);
    await restored.load();
    assert.deepEqual(restored.get('game-a'), first);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).version, 1);
  });

  test('rejects invalid measurements and corrupt persisted data', async () => {
    const root = await mkdtemp(join(tmpdir(), 'bigfish-learning-'));
    roots.push(root);
    const file = join(root, 'bad.json');
    const store = new GameLearningStore(file);
    await assert.rejects(
      store.record({ sessionId: 's', gameId: 'g', kind: 'hit', reactionMs: -1 }),
      /invalid-reaction-time/,
    );
    const { writeFile } = await import('node:fs/promises');
    await writeFile(file, '{broken', 'utf8');
    await assert.rejects(new GameLearningStore(file).load(), /game-learning-store-corrupt/);
  });
});

describe('mayUseCloudAnalysis', () => {
  test('local mode never calls cloud and hybrid/cloud obey the hourly budget', () => {
    assert.equal(mayUseCloudAnalysis({ mode: 'local', tokensUsedThisHour: 0, maxTokensPerHour: 1000 }, 10), false);
    assert.equal(mayUseCloudAnalysis({ mode: 'hybrid', tokensUsedThisHour: 900, maxTokensPerHour: 1000 }, 100), true);
    assert.equal(mayUseCloudAnalysis({ mode: 'cloud', tokensUsedThisHour: 901, maxTokensPerHour: 1000 }, 100), false);
    assert.equal(mayUseCloudAnalysis({ mode: 'cloud', tokensUsedThisHour: 0, maxTokensPerHour: 1000 }, 0), false);
  });
});
