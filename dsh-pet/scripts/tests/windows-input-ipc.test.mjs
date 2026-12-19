import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerWindowsInputIpc } from '../../runtime/electron-helper/main/windows-input-ipc.js';
describe('Windows input IPC authorization', () => {
  test('rejects input without capability and accepts only helper-owned window', async () => {
    const handlers = new Map(),
      win = { isDestroyed: () => false, webContents: { id: 1 } };
    let enabled = false;
    const controller = registerWindowsInputIpc({
      ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
      BrowserWindow: { fromWebContents: () => win },
      desktopCapturer: { getSources: async () => [{ id: 'window:123:0', name: 'Game' }] },
      petWindows: { state: { windows: new Map([['one', win]]) } },
      isCapabilityEnabled: () => enabled,
      platform: 'win32',
    });
    const event = { sender: win.webContents };
    await assert.rejects(
      handlers.get('pet:bigfish-input-start')(event, { sourceId: 'window:123:0' }),
      /permission-required/,
    );
    enabled = true;
    const result = await handlers.get('pet:bigfish-input-start')(event, { sourceId: 'window:123:0' });
    assert.equal(result.state, 'active');
    assert.equal(handlers.has('pet:bigfish-input-tap'), true);
    controller.stop();
  });
  test('rejects untrusted sender', async () => {
    const handlers = new Map();
    registerWindowsInputIpc({
      ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
      BrowserWindow: { fromWebContents: () => null },
      desktopCapturer: { getSources: async () => [] },
      petWindows: { state: { windows: new Map() } },
      isCapabilityEnabled: () => true,
      platform: 'win32',
    });
    assert.throws(() => handlers.get('pet:bigfish-input-stop')({ sender: {} }), /untrusted-sender/);
  });
});
