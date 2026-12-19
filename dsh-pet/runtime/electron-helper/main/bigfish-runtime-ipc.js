'use strict';

const { createBigFishRuntime } = require('./bigfish-runtime.js');

/** Expose session capability state to helper-owned pet windows only. */
function registerBigFishRuntimeIpc({
  ipcMain,
  BrowserWindow,
  petWindows,
  desktopCapturer,
  platform = process.platform,
  onCapabilityDisabled = () => {},
}) {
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

  ipcMain.handle('pet:bigfish-audio-sources', async (event) => {
    requirePetWindow(event);
    if (!runtime.getStatus().capabilities.systemAudio) throw new Error('bigfish-system-audio-permission-required');
    if (platform !== 'win32') throw new Error('bigfish-system-audio-windows-only');
    if (!desktopCapturer || typeof desktopCapturer.getSources !== 'function') {
      throw new Error('bigfish-system-audio-unavailable');
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1, height: 1 },
      fetchWindowIcons: false,
    });
    return sources
      .slice(0, 64)
      .filter((source) => typeof source.id === 'string' && typeof source.name === 'string')
      .map((source) => ({ id: source.id, name: source.name }));
  });

  ipcMain.handle('pet:bigfish-status', (event) => {
    requirePetWindow(event);
    return runtime.getStatus();
  });

  ipcMain.handle('pet:bigfish-capability', (event, request = {}) => {
    requirePetWindow(event);
    const wasEnabled = runtime.getStatus().capabilities[request.name] === true;
    if (request.enabled === false && wasEnabled) onCapabilityDisabled(request.name);
    return runtime.setCapability(request.name, request.enabled);
  });

  ipcMain.handle('pet:bigfish-stop-all', (event) => {
    requirePetWindow(event);
    for (const [name, enabled] of Object.entries(runtime.getStatus().capabilities)) {
      if (enabled) onCapabilityDisabled(name);
    }
    return runtime.stopAll('user-stopped');
  });

  return {
    isEnabled(name) {
      return runtime.getStatus().capabilities[name] === true;
    },
    stop() {
      runtime.stopAll('helper-shutdown');
    },
  };
}

module.exports = { registerBigFishRuntimeIpc };
