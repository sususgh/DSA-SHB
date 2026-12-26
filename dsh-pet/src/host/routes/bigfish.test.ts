/**
 * BigFish native-session route tests.
 *
 * Pin the DSH Agent handoff and bounded event-feed cursor contract without starting Electron.
 * @module dsh-pet/src/host/routes/bigfish.test
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NeuralMemoryStore } from '../game-agent/neural-memory-store.ts';

import { handleBigFishRoutes } from './bigfish.ts';
import type { RouteResult } from '../http.ts';
import type { PetRouteDeps } from './types.ts';

function deps(overrides: Partial<PetRouteDeps> = {}): PetRouteDeps {
  return {
    sendToActiveSession: async (text: string) => ({
      ok: true as const,
      sessionId: 'session-current',
      messageId: 'message-' + text.length,
    }),
    getBigFishEvents: (after: number) =>
      [
        { id: 2, role: 'assistant' as const, text: 'reply', time: 20 },
        { id: 3, role: 'user' as const, text: 'next', time: 30 },
      ].filter((event) => event.id > after),
    ctx: { logger: { warn: () => undefined } },
    ...overrides,
  } as unknown as PetRouteDeps;
}

async function call(
  method: string,
  rest: string,
  body?: string,
  query = '',
  dependencies = deps(),
): Promise<RouteResult | undefined> {
  return handleBigFishRoutes(dependencies, {
    url: new URL('http://localhost/' + query),
    rest,
    method,
    body,
  });
}

function json(result: RouteResult | undefined): { status: number; obj: Record<string, unknown> } {
  assert.ok(result);
  assert.equal(result.kind, 'json');
  return { status: result.status, obj: result.obj as Record<string, unknown> };
}

describe('handleBigFishRoutes', () => {
  test('leaves unrelated routes to the next handler', async () => {
    assert.equal(await call('GET', 'state'), undefined);
  });

  test('sends trimmed text to the active DSH session', async () => {
    let sent = '';
    const dependencies = deps({
      sendToActiveSession: async (text: string) => {
        sent = text;
        return { ok: true as const, sessionId: 'session-current', messageId: 'message-1' };
      },
    });
    const result = json(await call('POST', 'bigfish/chat', JSON.stringify({ text: '  hello  ' }), '', dependencies));
    assert.equal(result.status, 200);
    assert.equal(sent, 'hello');
    assert.equal(result.obj.ok, true);
    assert.equal(result.obj.sessionId, 'session-current');
    assert.equal(result.obj.messageId, 'message-1');
  });

  test('stores a screenshot attachment and forwards it with the same DSH message', async () => {
    const imageRef = {
      attachmentId: 'sha256:' + 'a'.repeat(64),
      mediaType: 'image/png',
      bytes: 3,
      width: 1,
      height: 1,
    };
    let receivedImage: unknown;
    let receivedText = '';
    const dependencies = deps({
      optionalService: () => ({
        saveImages: async () => [imageRef],
      }),
      sendToActiveSession: async (text: string, image?: unknown) => {
        receivedText = text;
        receivedImage = image;
        return { ok: true as const, sessionId: 'session-current', messageId: 'message-image' };
      },
    });
    const body = JSON.stringify({
      text: '请分析这张截图',
      attachment: { mediaType: 'image/png', data: Buffer.from('abc').toString('base64') },
    });
    const result = json(await call('POST', 'bigfish/chat', body, '', dependencies));
    assert.equal(result.obj.ok, true);
    assert.equal(receivedText, '请分析这张截图');
    assert.deepEqual(receivedImage, imageRef);
  });

  test('rejects empty text and malformed JSON', async () => {
    const empty = json(await call('POST', 'bigfish/chat', JSON.stringify({ text: '  ' })));
    assert.equal(empty.obj.ok, false);
    assert.equal(empty.obj.reason, 'bad-request');
    const malformed = json(await call('POST', 'bigfish/chat', '{'));
    assert.equal(malformed.status, 400);
    assert.equal(malformed.obj.reason, 'invalid-json');
  });

  test('routes learning through the active DSH chat and persists source text locally', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bigfish-learn-'));
    try {
      const neuralMemory = new NeuralMemoryStore(join(dir, 'memory.json'));
      let sent = '';
      const dependencies = deps({
        neuralMemory,
        sendToActiveSession: async (text: string) => {
          sent = text;
          return { ok: true as const, sessionId: 'session-current', messageId: 'learn-message-1' };
        },
      });
      const result = json(
        await call(
          'POST',
          'bigfish/learn',
          JSON.stringify({
            topicId: 'biology',
            content: 'Mitochondria produce most cellular ATP through oxidative phosphorylation.',
          }),
          '',
          dependencies,
        ),
      );
      assert.equal(result.obj.ok, true);
      assert.match(sent, /请学习并理解/);
      assert.match(sent, /Mitochondria/);
      assert.equal(result.obj.savedMemories, 1);
      const memories = await neuralMemory.list();
      assert.equal(memories.length, 1);
      assert.equal(memories[0].status, 'verified');
      assert.match(memories[0].evidence[0].summary, /oxidative phosphorylation/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('rejects empty or oversized learning content', async () => {
    const empty = json(await call('POST', 'bigfish/learn', JSON.stringify({ content: ' ' })));
    assert.equal(empty.obj.reason, 'bad-request');
    const oversized = json(await call('POST', 'bigfish/learn', JSON.stringify({ content: 'x'.repeat(8001) })));
    assert.equal(oversized.obj.reason, 'bad-request');
  });

  test('returns only events newer than the requested cursor', async () => {
    const result = json(await call('GET', 'bigfish/events', undefined, '?after=2'));
    assert.deepEqual(result.obj.events, [{ id: 3, role: 'user', text: 'next', time: 30 }]);
  });

  test('reports when no live native session is available', async () => {
    const dependencies = deps({
      sendToActiveSession: async () => ({ ok: false as const, message: 'no active session' }),
    });
    const result = json(await call('POST', 'bigfish/chat', JSON.stringify({ text: 'hello' }), '', dependencies));
    assert.equal(result.obj.ok, false);
    assert.equal(result.obj.reason, 'generate-error');
    assert.equal(result.obj.message, 'no active session');
  });

  test('reports when the singing engine is not configured', async () => {
    const result = json(
      await call('POST', 'bigfish/music/sing', JSON.stringify({ lyrics: '原创歌词', style: '流行' })),
    );
    assert.equal(result.obj.ok, false);
    assert.equal(result.obj.reason, 'unsupported');
  });

  test('generates a complete song through the configured singing provider', async () => {
    let receivedLyrics = '';
    const dependencies = deps({
      singing: {
        id: 'fake-ace-step',
        generate: async (request) => {
          receivedLyrics = request.lyrics;
          return {
            audio: new Uint8Array([1, 2, 3]),
            mediaType: 'audio/mpeg' as const,
            durationMs: 42_000,
            hasLeadVocals: true as const,
            hasMelody: true as const,
            hasAccompaniment: true as const,
          };
        },
      },
    });
    const result = json(
      await call(
        'POST',
        'bigfish/music/sing',
        JSON.stringify({ lyrics: '原创歌词', style: '轻快流行', tempoBpm: 120 }),
        '',
        dependencies,
      ),
    );
    assert.equal(result.obj.ok, true);
    assert.equal(result.obj.provider, 'fake-ace-step');
    assert.equal(result.obj.audioBase64, Buffer.from([1, 2, 3]).toString('base64'));
    assert.equal(receivedLyrics, '原创歌词');
  });

});
