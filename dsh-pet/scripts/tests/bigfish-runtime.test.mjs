'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBigFishRuntime, CAPABILITIES } = require('../../runtime/electron-helper/main/bigfish-runtime.js');

test('all BigFish capabilities default to disabled for every new session', () => {
  const runtime = createBigFishRuntime({ now: () => 1000 });
  const state = runtime.getStatus();
  assert.equal(state.state, 'ready');
  assert.equal(state.sessionStartedAt, 1000);
  assert.deepEqual(Object.keys(state.capabilities), [...CAPABILITIES]);
  assert.ok(Object.values(state.capabilities).every((enabled) => enabled === false));
});

test('capability changes are validated and published as a new revision', () => {
  const changes = [];
  const runtime = createBigFishRuntime({ onChange: (state) => changes.push(state) });
  const enabled = runtime.setCapability('screenObservation', true);
  assert.equal(enabled.capabilities.screenObservation, true);
  assert.equal(enabled.revision, 1);
  assert.equal(changes.length, 1);
  assert.throws(() => runtime.setCapability('unknown', true), /bigfish-capability-unknown/);
  assert.throws(() => runtime.setCapability('microphone', 1), /bigfish-capability-value-invalid/);
});

test('stopAll clears every capability and prevents re-enabling', () => {
  const runtime = createBigFishRuntime();
  runtime.setCapability('microphone', true);
  runtime.setCapability('inputControl', true);
  const stopped = runtime.stopAll('window-closed');
  assert.equal(stopped.state, 'stopped');
  assert.ok(Object.values(stopped.capabilities).every((enabled) => enabled === false));
  assert.throws(() => runtime.setCapability('microphone', true), /bigfish-runtime-stopped/);
  assert.equal(runtime.stopAll().state, 'stopped');
});
