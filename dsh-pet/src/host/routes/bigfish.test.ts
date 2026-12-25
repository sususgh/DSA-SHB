/**
 * BigFish native-session route tests.
 *
 * Pin the DSH Agent handoff and bounded event-feed cursor contract without starting Electron.
 * @module dsh-pet/src/host/routes/bigfish.test
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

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
});
