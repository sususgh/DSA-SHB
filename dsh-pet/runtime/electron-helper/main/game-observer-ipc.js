'use strict';

/**
 * Owns the single selected-game observer for the Electron helper.
 * Only helper-owned pet windows may invoke it. Frames are transient IPC messages;
 * they are never written to disk. The observer stops on owner destruction or app exit.
 */
const { createGameObserver } = require('../game-observer.js');

function registerGameObserverIpc({
  ipcMain,
  BrowserWindow,
  desktopCapturer,
  petWindows,
  platform = process.platform,
  isCapabilityEnabled = () => false,
}) {
  let ownerWebContentsId = null;
  let ownerDestroyedHandler = null;

  const observer = createGameObserver({
    desktopCapturer,
    platform,
    onFrame(frame) {
      if (ownerWebContentsId === null) return;
      const owner = BrowserWindow.getAllWindows().find(
        (win) => !win.isDestroyed() && win.webContents.id === ownerWebContentsId,
      );
      if (!owner) {
        observer.stop('owner-unavailable');
        return;
      }
      owner.webContents.send('pet:game-frame', frame);
    },
    onState(state) {
      if (ownerWebContentsId === null) return;
      const owner = BrowserWindow.getAllWindows().find(
        (win) => !win.isDestroyed() && win.webContents.id === ownerWebContentsId,
      );
      owner?.webContents.send('pet:game-observer-state', state);
    },
    onError(error) {
      console.error('[dsh-pet game observer] capture failed:', String(error?.message || error));
    },
  });

  function requireOwnedWindow(event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || ![...petWindows.state.windows.values()].includes(win)) {
      throw new Error('game-observer-untrusted-sender');
    }
    return win;
  }

  function requireScreenPermission() {
    if (!isCapabilityEnabled('screenObservation')) throw new Error('game-observer-screen-permission-required');
  }

  ipcMain.handle('pet:game-list-windows', async (event) => {
    requireOwnedWindow(event);
    requireScreenPermission();
    return observer.listWindows();
  });

  ipcMain.handle('pet:game-observer-start', async (event, options = {}) => {
    const win = requireOwnedWindow(event);
    requireScreenPermission();
    if (ownerWebContentsId !== null && ownerWebContentsId !== event.sender.id) {
      throw new Error('game-observer-already-owned');
    }
    const sourceId = typeof options.sourceId === 'string' ? options.sourceId : '';
    const interval = Number(options.interval);
    const available = await observer.listWindows();
    if (!available.some((source) => source.id === sourceId)) {
      throw new Error('game-observer-window-not-found');
    }
    ownerWebContentsId = event.sender.id;
    ownerDestroyedHandler = () => observer.stop('owner-destroyed');
    event.sender.once('destroyed', ownerDestroyedHandler);
    observer.start({ sourceId, interval });
    return observer.getStatus();
  });

  ipcMain.handle('pet:game-observer-status', (event) => {
    requireOwnedWindow(event);
    return observer.getStatus();
  });

  ipcMain.handle('pet:game-observer-stop', (event) => {
    requireOwnedWindow(event);
    if (ownerWebContentsId !== null && ownerWebContentsId !== event.sender.id) {
      throw new Error('game-observer-not-owner');
    }
    observer.stop('user-stopped');
    if (ownerDestroyedHandler) event.sender.removeListener('destroyed', ownerDestroyedHandler);
    ownerDestroyedHandler = null;
    ownerWebContentsId = null;
    return observer.getStatus();
  });

  return {
    stop() {
      observer.stop('host-shutdown');
      ownerWebContentsId = null;
      ownerDestroyedHandler = null;
    },
  };
}

module.exports = { registerGameObserverIpc };
