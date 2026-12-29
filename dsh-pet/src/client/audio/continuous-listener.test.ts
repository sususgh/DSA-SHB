import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createContinuousAuditorySession, type AudioChunk } from './continuous-listener.ts';

const chunk = (text: string): AudioChunk => ({
  data: new Uint8Array([1, 2, 3]),
  mediaType: 'audio/wav',
  capturedAt: Date.now(),
  final: true,
});

describe('createContinuousAuditorySession', () => {
  test('starts capture and forwards each distinct final transcript to DSH', async () => {
    let push: ((chunk: AudioChunk) => void) | undefined;
    const sent: string[] = [];
    const session = createContinuousAuditorySession({
      capture: {
        start: async (onChunk) => { push = onChunk; },
        stop: () => undefined,
      },
      transcribe: async (audio) => audio.data[0] === 1 ? '打开地图' : '',
      sendToDsh: async (text) => { sent.push(text); },
      subscribeReplies: () => () => undefined,
      speak: async () => undefined,
    });

    await session.start();
    assert.equal(session.getState(), 'listening');
    push?.(chunk('first'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(sent, ['打开地图']);
    await session.stop();
    assert.equal(session.getState(), 'idle');
  });

  test('does not send duplicate final transcripts twice in the de-duplication window', async () => {
    let push: ((chunk: AudioChunk) => void) | undefined;
    let sends = 0;
    const session = createContinuousAuditorySession({
      capture: {
        start: async (onChunk) => { push = onChunk; },
        stop: () => undefined,
      },
      transcribe: async () => '同一句话',
      sendToDsh: async () => { sends += 1; },
      subscribeReplies: () => () => undefined,
      speak: async () => undefined,
    });

    await session.start();
    push?.(chunk('one'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    push?.(chunk('two'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(sends, 1);
    await session.stop();
  });

  test('pause stops capture and resume restarts it', async () => {
    let starts = 0;
    let stops = 0;
    const session = createContinuousAuditorySession({
      capture: {
        start: async () => { starts += 1; },
        stop: () => { stops += 1; },
      },
      transcribe: async () => '',
      sendToDsh: async () => undefined,
      subscribeReplies: () => () => undefined,
      speak: async () => undefined,
    });

    await session.start();
    await session.pause();
    assert.equal(session.getState(), 'paused');
    await session.resume();
    assert.equal(starts, 2);
    assert.equal(stops, 1);
    await session.stop();
  });
});
