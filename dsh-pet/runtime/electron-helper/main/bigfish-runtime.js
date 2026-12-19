'use strict';

/**
 * BigFish 2.0 session-scoped capability controller.
 * Sensitive capabilities start disabled and are revoked when the helper exits.
 * This module does not capture media or inject input; adapters must consult it.
 */
const CAPABILITIES = Object.freeze([
  'screenObservation',
  'microphone',
  'systemAudio',
  'backgroundLearning',
  'inputControl',
]);

function createBigFishRuntime({ onChange = () => {}, now = Date.now } = {}) {
  const enabled = new Set();
  const startedAt = now();
  let stopped = false;
  let revision = 0;

  function snapshot(reason = 'status') {
    return {
      state: stopped ? 'stopped' : 'ready',
      sessionStartedAt: startedAt,
      updatedAt: now(),
      revision,
      reason,
      capabilities: Object.fromEntries(CAPABILITIES.map((name) => [name, enabled.has(name)])),
    };
  }

  function publish(reason) {
    revision += 1;
    const state = snapshot(reason);
    onChange(state);
    return state;
  }

  function setCapability(name, value) {
    if (stopped) throw new Error('bigfish-runtime-stopped');
    if (!CAPABILITIES.includes(name)) throw new Error('bigfish-capability-unknown');
    if (typeof value !== 'boolean') throw new Error('bigfish-capability-value-invalid');
    if (value) enabled.add(name);
    else enabled.delete(name);
    return publish('capability-changed');
  }

  function stopAll(reason = 'user-stopped') {
    if (stopped) return snapshot(reason);
    enabled.clear();
    stopped = true;
    return publish(reason);
  }

  return {
    getStatus: () => snapshot(),
    setCapability,
    stopAll,
    capabilities: CAPABILITIES,
  };
}

module.exports = { CAPABILITIES, createBigFishRuntime };
