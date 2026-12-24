import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameObserver, clampInterval } from '../../runtime/electron-helper/game-observer.js';

function fakeSource(id = 'window:1', name = 'Test Game') {
  return {
    id,
    name,
    thumbnail: {
      isEmpty: () => false,
      getSize: () => ({ width: 640, height: 360 }),
      toDataURL: () => 'data:image/png;base64,ZmFrZQ==',
    },
  };
}

describe('game observer', () => {
  test('lists only window sources and returns metadata, not image bytes', async () => {
    let request;
    const observer = createGameObserver({
      platform: 'win32',
      desktopCapturer: {
        getSources: async (options) => {
          request = options;
          return [fakeSource(), fakeSource('screen:1', 'Display 1')];
        },
      },
    });
    assert.deepEqual(await observer.listWindows(), [
      { id: 'window:1', kind: 'window', name: 'Test Game', thumbnailAvailable: true },
      { id: 'screen:1', kind: 'screen', name: 'Display 1', thumbnailAvailable: true },
    ]);
    assert.deepEqual(request.types, ['window', 'screen']);
  });

  test('captures only an explicitly selected window and emits transient frames', async () => {
    const frames = [];
    let callback;
    const observer = createGameObserver({
      platform: 'win32',
      desktopCapturer: {
        getSources: async (options) => {
          assert.deepEqual(options.types, ['window', 'screen']);
          return [fakeSource(), fakeSource('window:2', 'Other'), fakeSource('screen:1', 'Display 1')];
        },
      },
      onFrame: (frame) => frames.push(frame),
      setTimer: (fn) => {
        callback = fn;
        return { unref() {} };
      },
      clearTimer: () => {},
    });
    observer.start({ sourceId: 'window:2', interval: 500 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(frames.length, 1);
    assert.equal(frames[0].sourceId, 'window:2');
    assert.equal(frames[0].windowName, 'Other');
    assert.match(frames[0].dataUrl, /^data:image/);
    assert.equal(observer.getStatus().state, 'running');
    observer.stop('test');
    assert.equal(observer.getStatus().state, 'stopped');
    assert.equal(typeof callback, 'function');
  });

  test('refuses non-Windows and requires an explicit selected source', async () => {
    const observer = createGameObserver({ platform: 'linux', desktopCapturer: { getSources: async () => [] } });
    await assert.rejects(observer.listWindows(), /windows-only/);
    assert.throws(() => observer.start({ sourceId: ' ' }), /source-required/);
  });

  test('bounds capture interval', () => {
    assert.equal(clampInterval(1), 100);
    assert.equal(clampInterval(99999), 2000);
    assert.equal(clampInterval(500), 500);
  });
});
