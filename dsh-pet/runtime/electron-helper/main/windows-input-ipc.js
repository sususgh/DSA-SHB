'use strict';
const { createWindowsInputController } = require('../windows-input.js');
function registerWindowsInputIpc({
  ipcMain,
  BrowserWindow,
  desktopCapturer,
  petWindows,
  isCapabilityEnabled = () => false,
  platform = process.platform,
}) {
  const controller = createWindowsInputController({ platform, desktopCapturer });
  function requirePet(event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || ![...petWindows.state.windows.values()].includes(win))
      throw new Error('bigfish-input-untrusted-sender');
    return win;
  }
  function requirePermission() {
    if (!isCapabilityEnabled('inputControl')) throw new Error('bigfish-input-permission-required');
  }
  ipcMain.handle('pet:bigfish-input-start', async (event, request = {}) => {
    requirePet(event);
    requirePermission();
    return controller.start({ sourceId: request.sourceId });
  });
  ipcMain.handle('pet:bigfish-input-tap', async (event, key) => {
    requirePet(event);
    requirePermission();
    return controller.tapKey(key);
  });
  ipcMain.handle('pet:bigfish-input-click', async (event) => {
    requirePet(event);
    requirePermission();
    return controller.click();
  });
  ipcMain.handle('pet:bigfish-input-stop', (event) => {
    requirePet(event);
    return controller.stop('user-stopped');
  });
  return {
    stop() {
      controller.stop('helper-shutdown');
    },
  };
}
module.exports = { registerWindowsInputIpc };
