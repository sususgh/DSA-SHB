'use strict';
const { execFile: nodeExecFile } = require('node:child_process');
const { promisify } = require('node:util');
const ALLOWED_KEYS = Object.freeze({
  W: 87,
  A: 65,
  S: 83,
  D: 68,
  E: 69,
  F: 70,
  Q: 81,
  R: 82,
  SPACE: 32,
  SHIFT: 16,
  CTRL: 17,
  ALT: 18,
  UP: 38,
  DOWN: 40,
  LEFT: 37,
  RIGHT: 39,
  ENTER: 13,
  ESC: 27,
  TAB: 9,
});
const POWERSHELL_SOURCE = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -TypeDefinition @'",
  'using System; using System.Runtime.InteropServices;',
  'public static class BigFishNativeInput {',
  '[StructLayout(LayoutKind.Sequential)] struct INPUT { public UInt32 type; public U U; }',
  '[StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public K k; [FieldOffset(0)] public M m; }',
  '[StructLayout(LayoutKind.Sequential)] struct K { public UInt16 vk, scan; public UInt32 flags, time; public IntPtr extra; }',
  '[StructLayout(LayoutKind.Sequential)] struct M { public Int32 dx,dy; public UInt32 data,flags,time; public IntPtr extra; }',
  '[DllImport("user32.dll")] static extern UInt32 SendInput(UInt32 n, INPUT[] p, Int32 size);',
  '[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
  '[DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);',
  '[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);',
  '[DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);',
  '[DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);',
  '[DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h, ref POINT p);',
  '[StructLayout(LayoutKind.Sequential)] struct RECT { public int l,t,r,b; }',
  '[StructLayout(LayoutKind.Sequential)] struct POINT { public int x,y; }',
  'static void Check(IntPtr h) { if(!IsWindow(h)||!IsWindowVisible(h)) throw new Exception("target-window-unavailable"); if(GetForegroundWindow()!=h) throw new Exception("target-window-not-foreground"); }',
  'public static void Tap(IntPtr h, UInt16 vk) { Check(h); INPUT[] a=new INPUT[1]; a[0].type=1; a[0].U.k.vk=vk; INPUT[] b=new INPUT[1]; b[0].type=1; b[0].U.k.vk=vk; b[0].U.k.flags=2; if(SendInput(1,a,Marshal.SizeOf(typeof(INPUT)))!=1) throw new Exception("keydown-failed"); System.Threading.Thread.Sleep(65); SendInput(1,b,Marshal.SizeOf(typeof(INPUT))); }',
  'public static void Click(IntPtr h) { Check(h); POINT p; RECT r; if(!GetCursorPos(out p)||!ScreenToClient(h,ref p)||!GetClientRect(h,out r)) throw new Exception("cursor-unavailable"); if(p.x<0||p.y<0||p.x>=r.r||p.y>=r.b) throw new Exception("cursor-outside-target-window"); INPUT[] a=new INPUT[1]; a[0].type=0; a[0].U.m.flags=2; INPUT[] b=new INPUT[1]; b[0].type=0; b[0].U.m.flags=4; if(SendInput(1,a,Marshal.SizeOf(typeof(INPUT)))!=1) throw new Exception("mousedown-failed"); SendInput(1,b,Marshal.SizeOf(typeof(INPUT))); }',
  '}',
  "'@",
  '$h = [IntPtr]::new([Int64]$env:BIGFISH_TARGET_HWND)',
  "if ($env:BIGFISH_ACTION -eq 'tap') { [BigFishNativeInput]::Tap($h,[UInt16]$env:BIGFISH_KEY) } elseif ($env:BIGFISH_ACTION -eq 'click') { [BigFishNativeInput]::Click($h) } elseif ($env:BIGFISH_ACTION -eq 'validate') { Write-Output 'BigFish SendInput interop compiled.' } else { throw 'unsupported-action' }",
].join('\n');
function encodePowerShell(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}
function createWindowsInputController({
  platform = process.platform,
  desktopCapturer,
  execFile = nodeExecFile,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  leaseMs = 5000,
} = {}) {
  const run = promisify(execFile);
  let target = null,
    leaseTimer = null,
    active = false,
    generation = 0;
  function stop(reason = 'stopped') {
    generation++;
    active = false;
    target = null;
    if (leaseTimer) clearTimer(leaseTimer);
    leaseTimer = null;
    return { state: 'stopped', reason };
  }
  async function start({ sourceId } = {}) {
    if (platform !== 'win32') throw new Error('windows-input-only');
    if (!desktopCapturer || typeof desktopCapturer.getSources !== 'function')
      throw new Error('desktop-capturer-unavailable');
    const match = /^window:(\d+)(?::|$)/.exec(String(sourceId || ''));
    if (!match) throw new Error('invalid-window-source');
    const hwnd = Number(match[1]);
    if (!Number.isSafeInteger(hwnd) || hwnd <= 0) throw new Error('invalid-window-handle');
    const sources = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 1, height: 1 },
      fetchWindowIcons: false,
    });
    const source = sources.find((item) => item.id === sourceId);
    if (!source) throw new Error('target-window-not-found');
    stop('replaced');
    target = { sourceId, hwnd, name: String(source.name || '').slice(0, 120) };
    active = true;
    renewLease();
    return { state: 'active', target: target.name, leaseMs: Math.max(1000, Math.min(leaseMs, 5000)) };
  }
  function renewLease() {
    if (leaseTimer) clearTimer(leaseTimer);
    const leaseGeneration = generation;
    leaseTimer = setTimer(
      () => {
        if (generation === leaseGeneration) stop('lease-expired');
      },
      Math.max(1000, Math.min(leaseMs, 5000)),
    );
    leaseTimer?.unref?.();
  }
  async function perform(action, key) {
    if (platform !== 'win32') throw new Error('windows-input-only');
    if (!active || !target) throw new Error('input-lease-required');
    if (action === 'tap' && !Object.prototype.hasOwnProperty.call(ALLOWED_KEYS, key))
      throw new Error('key-not-allowed');
    const args = [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encodePowerShell(POWERSHELL_SOURCE),
    ];
    const env = {
      ...process.env,
      BIGFISH_TARGET_HWND: String(target.hwnd),
      BIGFISH_ACTION: action,
      BIGFISH_KEY: action === 'tap' ? String(ALLOWED_KEYS[key]) : '',
    };
    try {
      await run('powershell.exe', args, { windowsHide: true, timeout: 2500, env, maxBuffer: 1024 * 1024 });
      renewLease();
      return { ok: true, action, key: key || null, target: target.name };
    } catch (error) {
      const detail = String(error?.stderr || error?.message || 'windows-input-failed');
      if (error && (error.killed || error.signal || error.code === 'ETIMEDOUT')) stop('input-process-timeout');
      if (detail.includes('target-window-not-foreground') || detail.includes('target-window-unavailable'))
        stop('target-window-lost');
      throw new Error(detail.trim().slice(0, 300));
    }
  }
  return {
    start,
    tapKey(key) {
      return perform('tap', String(key || '').toUpperCase());
    },
    click() {
      return perform('click');
    },
    stop,
    getStatus() {
      return { state: active ? 'active' : 'stopped', target: target?.name || null };
    },
  };
}
module.exports = { ALLOWED_KEYS, POWERSHELL_SOURCE, createWindowsInputController, encodePowerShell };
