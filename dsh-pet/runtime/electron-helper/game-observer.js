'use strict';

/**
 * Windows game-window observer lifecycle.
 *
 * Captures only an explicitly selected window, emits transient frame data to the
 * caller, and never writes images to disk. The owner must explicitly start it.
 * Minimize/restore of the DSH UI is deliberately not a stop condition.
 */

const DEFAULT_INTERVAL_MS = 250;
const MIN_INTERVAL_MS = 100;
const MAX_INTERVAL_MS = 2000;
const MAX_FRAME_EDGE = 960;

function clampInterval(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, Math.round(number)));
}

function createGameObserver({
  desktopCapturer,
  platform = process.platform,
  onFrame = () => {},
  onState = () => {},
  onError = () => {},
  setTimer = setInterval,
  clearTimer = clearInterval,
}) {
  let timer;
  let selectedSourceId = '';
  let intervalMs = DEFAULT_INTERVAL_MS;
  let running = false;
  let inFlightGeneration = null;
  let generation = 0;

  const publish = (state, extra = {}) => {
    onState({ state, selectedSourceId: selectedSourceId || null, intervalMs, ...extra });
  };

  async function listWindows() {
    if (platform !== 'win32') throw new Error('game-observer-windows-only');
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: MAX_FRAME_EDGE, height: MAX_FRAME_EDGE },
      fetchWindowIcons: false,
    });
    return sources.map((source) => ({
      id: source.id,
      kind: String(source.id || '').startsWith('screen:') ? 'screen' : 'window',
      name: String(source.name || '').slice(0, 160),
      thumbnailAvailable: Boolean(source.thumbnail && !source.thumbnail.isEmpty()),
    }));
  }

  async function capture(expectedGeneration) {
    if (!running || inFlightGeneration === expectedGeneration || expectedGeneration !== generation) return;
    inFlightGeneration = expectedGeneration;
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: MAX_FRAME_EDGE, height: MAX_FRAME_EDGE },
        fetchWindowIcons: false,
      });
      if (!running || expectedGeneration !== generation) return;
      const source = sources.find((item) => item.id === selectedSourceId);
      if (!source) {
        stop('selected-window-unavailable');
        return;
      }
      if (!source.thumbnail || source.thumbnail.isEmpty()) {
        publish('running', { frameAvailable: false, reason: 'window-not-capturable' });
        return;
      }
      const size = source.thumbnail.getSize();
      if (!size.width || !size.height) return;
      // The data URL is transient and must not be persisted by this module.
      onFrame({
        sourceId: source.id,
        windowName: String(source.name || '').slice(0, 160),
        capturedAt: Date.now(),
        width: size.width,
        height: size.height,
        dataUrl: source.thumbnail.toDataURL(),
      });
    } catch (error) {
      onError(error instanceof Error ? error : new Error(String(error)));
      publish('error');
      stop('capture-error');
    } finally {
      if (inFlightGeneration === expectedGeneration) inFlightGeneration = null;
    }
  }

  function start({ sourceId, interval = DEFAULT_INTERVAL_MS } = {}) {
    if (typeof sourceId !== 'string' || !sourceId.trim() || sourceId.length > 512) {
      throw new Error('game-observer-source-required');
    }
    if (platform !== 'win32') throw new Error('game-observer-windows-only');
    stop('replaced');
    selectedSourceId = sourceId;
    intervalMs = clampInterval(interval);
    running = true;
    const currentGeneration = generation;
    publish('running');
    void capture(currentGeneration);
    timer = setTimer(() => void capture(currentGeneration), intervalMs);
    timer?.unref?.();
  }

  function stop(reason = 'user-stopped') {
    generation += 1;
    running = false;
    if (timer) clearTimer(timer);
    timer = undefined;
    publish('stopped', { reason });
  }

  function getStatus() {
    return { state: running ? 'running' : 'stopped', selectedSourceId: selectedSourceId || null, intervalMs };
  }

  return { listWindows, start, stop, getStatus };
}

module.exports = { createGameObserver, clampInterval, DEFAULT_INTERVAL_MS, MIN_INTERVAL_MS, MAX_INTERVAL_MS };
