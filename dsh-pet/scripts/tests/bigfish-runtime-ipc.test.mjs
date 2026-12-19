import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerBigFishRuntimeIpc } from '../../runtime/electron-helper/main/bigfish-runtime-ipc.js';

test('BigFish capability IPC is limited to helper-owned pet windows', async () => {
  const handlers = new Map();
  const sender = new EventEmitter();
  sender.id = 7;
  const messages = [];
  const win = {
    webContents: {
      id: 7,
      send(channel, payload) {
        messages.push({ channel, payload });
      },
    },
    isDestroyed: () => false,
  };
  const BrowserWindow = {
    fromWebContents: (candidate) => (candidate === sender ? win : null),
  };
  const petWindows = { state: { windows: new Map([['fish', win]]) } };
  const ipcMain = {
    handle(channel, handler) {
      handlers.set(channel, handler);
    },
  };
  const desktopCapturer = {
    async getSources() {
      return [
        { id: 'screen:1:0', name: 'Primary display', thumbnail: 'ignored' },
        { id: 'screen:2:0', name: 'Secondary display', thumbnail: 'ignored' },
      ];
    },
  };
  const lifecycle = registerBigFishRuntimeIpc({
    ipcMain,
    BrowserWindow,
    petWindows,
    desktopCapturer,
    platform: 'win32',
  });

  const status = await handlers.get('pet:bigfish-status')({ sender });
  assert.equal(status.capabilities.microphone, false);

  const changed = await handlers.get('pet:bigfish-capability')({ sender }, { name: 'microphone', enabled: true });
  assert.equal(changed.capabilities.microphone, true);
  assert.equal(messages.at(-1).channel, 'pet:bigfish-status');

  await assert.rejects(
    handlers.get('pet:bigfish-audio-sources')({ sender }),
    /bigfish-system-audio-permission-required/,
  );
  await handlers.get('pet:bigfish-capability')({ sender }, { name: 'systemAudio', enabled: true });
  const audioSources = await handlers.get('pet:bigfish-audio-sources')({ sender });
  assert.deepEqual(audioSources, [
    { id: 'screen:1:0', name: 'Primary display' },
    { id: 'screen:2:0', name: 'Secondary display' },
  ]);

  assert.throws(
    () =>
      handlers.get('pet:bigfish-capability')({ sender: new EventEmitter() }, { name: 'inputControl', enabled: true }),
    /bigfish-untrusted-sender/,
  );

  const stopped = await handlers.get('pet:bigfish-stop-all')({ sender });
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.capabilities.microphone, false);
  lifecycle.stop();
});
