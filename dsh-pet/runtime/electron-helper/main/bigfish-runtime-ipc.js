'use strict';

const { createBigFishRuntime } = require('./bigfish-runtime.js');

/** Expose session capability state to helper-owned pet windows only. */
function registerBigFishRuntimeIpc({ ipcMain, BrowserWindow, petWindows }) {
  const runtime = createBigFishRuntime({
    onChange(state) {
      for (const win of petWindows.state.windows.values()) {
        if (!win.isDestroyed()) win.webContents.send('pet:bigfish-status', state);
      }
    },
  });

  function requirePetWindow(event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || ![...petWindows.state.windows.values()].includes(win)) {
      throw new Error('bigfish-untrusted-sender');
    }
    return win;
  }

  ipcMain.handle('pet:bigfish-status', (event) => {
    requirePetWindow(event);
    return runtime.getStatus();
  });

  ipcMain.handle('pet:bigfish-capability', (event, request = {}) => {
    requirePetWindow(event);
    return runtime.setCapability(request.name, request.enabled);
  });

  ipcMain.handle('pet:bigfish-stop-all', (event) => {
    requirePetWindow(event);
    return runtime.stopAll('user-stopped');
  });

  return {
    stop() {
      runtime.stopAll('helper-shutdown');
    },
  };
}

module.exports = { registerBigFishRuntimeIpc };
