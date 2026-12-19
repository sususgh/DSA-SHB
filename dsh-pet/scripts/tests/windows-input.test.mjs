import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsInputController, ALLOWED_KEYS } from '../../runtime/electron-helper/windows-input.js';
const source = { id: 'window:12345:0', name: 'Test Game' };
describe('Windows input controller', () => {
  test('requires Windows and a listed selected window', async () => {
    await assert.rejects(
      createWindowsInputController({ platform: 'linux' }).start({ sourceId: source.id }),
      /windows-input-only/,
    );
    const c = createWindowsInputController({ platform: 'win32', desktopCapturer: { getSources: async () => [] } });
    await assert.rejects(c.start({ sourceId: source.id }), /target-window-not-found/);
  });
  test('requires an active lease and valid HWND before input', async () => {
    const c = createWindowsInputController({
      platform: 'win32',
      desktopCapturer: { getSources: async () => [source] },
      execFile: (_c, _a, _o, cb) => cb(null, '', ''),
      setTimer: () => ({ unref() {} }),
    });
    await assert.rejects(c.start({ sourceId: 'window:bad' }), /invalid-window-source/);
    await assert.rejects(c.tapKey('W'), /input-lease-required/);
    await c.start({ sourceId: source.id });
    assert.deepEqual(await c.tapKey('W'), { ok: true, action: 'tap', key: 'W', target: 'Test Game' });
    await c.click();
    c.stop('test');
    assert.equal(c.getStatus().state, 'stopped');
  });
  test('rejects keys outside the allowlist', async () => {
    assert.ok(ALLOWED_KEYS.W && ALLOWED_KEYS.SPACE);
    const c = createWindowsInputController({
      platform: 'win32',
      desktopCapturer: { getSources: async () => [source] },
      execFile: (_c, _a, _o, cb) => cb(null, '', ''),
      setTimer: () => ({ unref() {} }),
    });
    await c.start({ sourceId: source.id });
    await assert.rejects(c.tapKey('DELETE'), /key-not-allowed/);
  });
  test('lease expiry revokes target', async () => {
    let expire;
    const c = createWindowsInputController({
      platform: 'win32',
      desktopCapturer: { getSources: async () => [source] },
      execFile: (_c, _a, _o, cb) => cb(null, '', ''),
      setTimer: (fn) => ((expire = fn), { unref() {} }),
      clearTimer() {},
    });
    await c.start({ sourceId: source.id });
    expire();
    assert.equal(c.getStatus().state, 'stopped');
    await assert.rejects(c.tapKey('W'), /input-lease-required/);
  });
});
