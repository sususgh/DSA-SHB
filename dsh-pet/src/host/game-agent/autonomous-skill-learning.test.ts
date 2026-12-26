import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NeuralMemoryStore } from './neural-memory-store.ts';
import { AutonomousSkillLearningWorker } from './autonomous-skill-learning.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('BigFish autonomous skill learning', () => {
  test('requires explicit computer-control confirmation and an active DSH session', () => {
    const memory = new NeuralMemoryStore('/tmp/not-used.json');
    const session: { value?: string } = {};
    const worker = new AutonomousSkillLearningWorker({
      memory,
      sendToActiveSession: async () => ({ ok: false as const, message: 'not-used' }),
      getActiveSessionId: () => session.value,
    });
    assert.throws(() => worker.setConsent(true, true), /active-dsh-session-required/);
    session.value = 'dsh-session';
    assert.throws(() => worker.setConsent(true, false), /computer-control-confirmation-required/);
    worker.stop();
  });

  test('keeps unattended consent active beyond the old 30-second lease until explicitly stopped', () => {
    const memory = new NeuralMemoryStore('/tmp/not-used.json');
    let now = 1_800_000_000_000;
    const worker = new AutonomousSkillLearningWorker({
      memory,
      sendToActiveSession: async () => ({ ok: false as const, message: 'not-used' }),
      getActiveSessionId: () => 'dsh-session',
      now: () => now,
    });
    worker.setConsent(true, true);
    now += 60_000;
    assert.equal(worker.getState().enabled, true);
    worker.setConsent(false);
    assert.equal(worker.getState().enabled, false);
    worker.stop();
  });

  test('keeps consent enabled while the active DSH session is temporarily unavailable', () => {
    const memory = new NeuralMemoryStore('/tmp/not-used.json');
    const session: { value?: string } = { value: 'dsh-session' };
    const worker = new AutonomousSkillLearningWorker({
      memory,
      sendToActiveSession: async () => ({ ok: false as const, message: 'not-used' }),
      getActiveSessionId: () => session.value,
    });
    worker.setConsent(true, true);
    session.value = undefined;
    assert.equal(worker.heartbeat().enabled, true);
    session.value = 'dsh-session';
    assert.equal(worker.heartbeat().enabled, true);
    worker.setConsent(false);
    assert.equal(worker.getState().enabled, false);
    worker.stop();
  });

  test('sends research through the active DSH session and stores cited results as candidates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-skill-learning-'));
    try {
      const memory = new NeuralMemoryStore(join(dir, 'memory.json'));
      let sent = '';
      const worker = new AutonomousSkillLearningWorker({
        memory,
        sendToActiveSession: async (text) => {
          sent = text;
          return { ok: true as const, sessionId: 'dsh-session', messageId: 'research-1' };
        },
        getActiveSessionId: () => 'dsh-session',
      });
      const state = worker.setConsent(true, true);
      assert.equal(state.enabled, true);
      await wait(20);
      assert.match(sent, /国内外新闻资讯媒体/);
      assert.match(sent, /风俗民情/);
      assert.match(sent, /神话传说、民间故事/);
      assert.match(sent, /不要下载或执行代码/);
      assert.match(sent, /不要因 Token 消耗较多或达到人为每日轮数上限而自行关闭/);
      const marker = sent.match(/BF-SKILL-RESULT-[a-z0-9-]+/)?.[0];
      assert.ok(marker);
      await worker.observeAssistantMessage(
        'dsh-session',
        marker +
          '\nSkill: data visualization. Use a clear question, select an appropriate chart, label axes, and validate data quality before presenting results. ' +
          'Source one https://example.org/guide and source two https://docs.example.org/reference provide the research basis.',
      );
      const items = await memory.list({ includeCandidates: true });
      assert.equal(items.length, 1);
      assert.equal(items[0].status, 'candidate');
      assert.equal(items[0].evidence.length >= 3, true);
      assert.equal(items[0].topicId.startsWith('autonomous-skill-'), true);
      assert.equal((await memory.retrieve(items[0].topicId)).length, 0);
      worker.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('ignores assistant results without two public source URLs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-skill-learning-'));
    try {
      const memory = new NeuralMemoryStore(join(dir, 'memory.json'));
      let sent = '';
      const worker = new AutonomousSkillLearningWorker({
        memory,
        sendToActiveSession: async (text) => {
          sent = text;
          return { ok: true as const, sessionId: 's', messageId: 'm' };
        },
        getActiveSessionId: () => 's',
      });
      worker.setConsent(true, true);
      await wait(20);
      const marker = sent.match(/BF-SKILL-RESULT-[a-z0-9-]+/)?.[0];
      assert.ok(marker);
      worker.observeAssistantMessage(
        's',
        marker +
          ' A useful but uncited research summary with enough words to pass the length check. ' +
          'extra details '.repeat(12),
      );
      assert.equal((await memory.list({ includeCandidates: true })).length, 0);
      worker.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
