'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { registerBigFishRuntimeIpc } = require('../../runtime/electron-helper/main/bigfish-runtime-ipc.js');

test('BigFish capability IPC is limited to helper-owned pet windows', async () => {
  const handlers = new Map();
  const sender = new EventEmitter();
  sender.id = 7;
  const messages = [];
  const win = {
    webContents: { id: 7, send(channel, payload) { messages.push({ channel, payload }); } },
    isDestroyed: () => false,
  };
  const BrowserWindow = {
    fromWebContents: (candidate) => (candidate === sender ? win : null),
  };
  const petWindows = { state: { windows: new Map([['fish', win]]) } };
  const ipcMain = { handle(channel, handler) { handlers.set(channel, handler); } };
  const lifecycle = registerBigFishRuntimeIpc({ ipcMain, BrowserWindow, petWindows });

  const status = await handlers.get('pet:bigfish-status')({ sender });
  assert.equal(status.capabilities.microphone, false);

  const changed = await handlers.get('pet:bigfish-capability')(
    { sender },
    { name: 'microphone', enabled: true },
  );
  assert.equal(changed.capabilities.microphone, true);
  assert.equal(messages.at(-1).channel, 'pet:bigfish-status');

  await assert.rejects(
    handlers.get('pet:bigfish-capability')({ sender: new EventEmitter() }, { name: 'inputControl', enabled: true }),
    /bigfish-untrusted-sender/,
  );

  const stopped = await handlers.get('pet:bigfish-stop-all')({ sender });
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.capabilities.microphone, false);
  lifecycle.stop();
});
