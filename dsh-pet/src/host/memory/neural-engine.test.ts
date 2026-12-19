import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BigFishNeuralMemory } from './neural-engine.ts';

const roots: string[] = [];
async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'bigfish-memory-'));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const request = (petId: string, userText: string) => ({
  petId, userText,
  prepared: { system: 'base', history: [], userText },
  raw: { persona: '', now: 100, memes: [], actions: [], pet: { id: petId, name: petId, entry: 'main', display: 'both' } },
});

describe('BigFishNeuralMemory', () => {
  test('durable candidates stay pending until explicit approval', async () => {
    const engine = new BigFishNeuralMemory(await workspace());
    await engine.capture({ petId: 'pet-a', userText: '我希望以后保留原来的动画音效，不要覆盖。', replyText: '好的', ts: 100 });
    const pending = await engine.list({ status: 'pending', petId: 'pet-a' });
    assert.equal(pending.length, 1);
    assert.equal(await engine.recall(request('pet-a', '动画音效')), undefined);
    assert.equal(await engine.review(pending[0]!.id, 'approved'), true);
    const recalled = await engine.recall(request('pet-a', '动画音效')));
    assert.ok(recalled?.system.includes('保留原来的动画音效'));
  });

  test('shared knowledge crosses pets while private project memory stays isolated', async () => {
    const engine = new BigFishNeuralMemory(await workspace());
    await engine.capture({ petId: 'pet-a', userText: '我喜欢简洁清晰的中文回答风格。', replyText: '收到', ts: 100 });
    await engine.capture({ petId: 'pet-a', userText: '这个项目正在开发一个独立的音频通知队列。', replyText: '收到', ts: 101 });
    for (const node of await engine.list({ status: 'pending', petId: 'pet-a' })) await engine.review(node.id, 'approved');
    const shared = await engine.recall(request('pet-b', '中文回答风格'));
    assert.ok(shared?.system.includes('简洁清晰'));
    assert.equal(await engine.recall(request('pet-b', '独立的音频通知队列')), undefined);
  });

  test('memory survives restart and can be removed', async () => {
    const root = await workspace();
    const first = new BigFishNeuralMemory(root);
    await first.capture({ petId: 'pet-a', userText: '我希望以后保留原来的动画音效。', replyText: '好', ts: 100 });
    const id = (await first.list({ status: 'pending' }))[0]!.id;
    const second = new BigFishNeuralMemory(root);
    assert.equal((await second.list({ status: 'pending' })).length, 1);
    assert.equal(await second.remove(id), true);
    assert.equal((await first.list()).length, 0);
  });
});