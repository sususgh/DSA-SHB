import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerGameObserverIpc } from '../../runtime/electron-helper/main/game-observer-ipc.js';

function fixture() {
  const handlers = new Map();
  const sender = new EventEmitter();
  sender.id = 41;
  const sent = [];
  const win = {
    webContents: {
      id: sender.id,
      send(channel, payload) {
        sent.push({ channel, payload });
      },
    },
    isDestroyed: () => false,
  };
  const BrowserWindow = {
    fromWebContents: (candidate) => (candidate === sender ? win : null),
    getAllWindows: () => [win],
  };
  const ipcMain = {
    handle(channel, fn) {
      handlers.set(channel, fn);
    },
  };
  const thumbnail = {
    isEmpty: () => false,
    getSize: () => ({ width: 320, height: 180 }),
    toDataURL: () => 'data:image/png;base64,AA==',
  };
  const desktopCapturer = {
    async getSources() {
      return [{ id: 'window:7:0', name: 'Test Game', thumbnail }];
    },
  };
  const petWindows = { state: { windows: new Map([['main', win]]) } };
  const lifecycle = registerGameObserverIpc({
    ipcMain,
    BrowserWindow,
    desktopCapturer,
    petWindows,
    platform: 'win32',
    isCapabilityEnabled: () => true,
  });
  return { handlers, sender, sent, lifecycle };
}

test('game observer IPC refuses capture until screen permission is granted', async () => {
  const f = fixture();
  // The fixture grants permission for the normal-path tests; this separate handler proves the guard itself.
  const handlers = new Map();
  const sender = f.sender;
  const win = { webContents: { id: sender.id, send() {} }, isDestroyed: () => false };
  const BrowserWindow = {
    fromWebContents: (candidate) => (candidate === sender ? win : null),
    getAllWindows: () => [win],
  };
  const ipcMain = {
    handle(channel, fn) {
      handlers.set(channel, fn);
    },
  };
  const desktopCapturer = {
    async getSources() {
      return [];
    },
  };
  const petWindows = { state: { windows: new Map([['main', win]]) } };
  const lifecycle = registerGameObserverIpc({ ipcMain, BrowserWindow, desktopCapturer, petWindows, platform: 'win32' });
  await assert.rejects(handlers.get('pet:game-list-windows')({ sender }), /game-observer-screen-permission-required/);
  lifecycle.stop();
  f.lifecycle.stop();
});

test('game observer IPC lists only sanitized window metadata', async () => {
  const f = fixture();
  const windows = await f.handlers.get('pet:game-list-windows')({ sender: f.sender });
  assert.deepEqual(windows, [
    {
      id: 'window:7:0',
      kind: 'window',
      name: 'Test Game',
      thumbnailAvailable: true,
    },
  ]);
  f.lifecycle.stop();
});

test('game observer IPC requires an explicitly selected available window', async () => {
  const f = fixture();
  await assert.rejects(
    f.handlers.get('pet:game-observer-start')({ sender: f.sender }, { sourceId: 'missing' }),
    /game-observer-window-not-found/,
  );
  f.lifecycle.stop();
});

test('game observer IPC starts and stops only for the owning helper window', async () => {
  const f = fixture();
  const status = await f.handlers.get('pet:game-observer-start')(
    { sender: f.sender },
    { sourceId: 'window:7:0', interval: 250 },
  );
  assert.equal(status.state, 'running');
  await assert.rejects(
    Promise.resolve().then(() =>
      f.handlers.get('pet:game-observer-stop')({ sender: Object.assign(new EventEmitter(), { id: 99 }) }),
    ),
    /game-observer-untrusted-sender/,
  );
  const stopped = f.handlers.get('pet:game-observer-stop')({ sender: f.sender });
  assert.equal(stopped.state, 'stopped');
  f.lifecycle.stop();
});
