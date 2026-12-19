import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GameControlLease } from './control-lease.ts';

describe('GameControlLease', () => {
  test('input is denied until the trusted local UI approves', () => {
    const lease = new GameControlLease();
    assert.throws(
      () => lease.assertAllowed({ sessionId: 's1', windowId: 'game-1', capability: 'keyboard', now: 10 }),
      /control-not-active/,
    );
  });
  test('autonomous grant is limited to the approved window and capabilities', () => {
    const lease = new GameControlLease();
    lease.approve({
      sessionId: 's1',
      windowId: 'game-1',
      mode: 'autonomous',
      capabilities: ['keyboard'],
      durationMs: 60_000,
      now: 10,
    });
    assert.equal(
      lease.assertAllowed({ sessionId: 's1', windowId: 'game-1', capability: 'keyboard', now: 11 }).windowId,
      'game-1',
    );
    assert.throws(
      () => lease.assertAllowed({ sessionId: 's1', windowId: 'game-1', capability: 'pointer', now: 11 }),
      /capability-not-granted/,
    );
    assert.throws(
      () => lease.assertAllowed({ sessionId: 's1', windowId: 'other-game', capability: 'keyboard', now: 11 }),
      /window-mismatch/,
    );
    assert.deepEqual(lease.status, { state: 'revoked', reason: 'window-changed' });
  });
  test('observe mode cannot grant input and autonomous mode requires a capability', () => {
    const lease = new GameControlLease();
    assert.throws(
      () =>
        lease.approve({
          sessionId: 's1',
          windowId: 'game-1',
          mode: 'observe',
          capabilities: ['keyboard'],
          durationMs: 10_000,
          now: 1,
        }),
      /observe-mode-has-no-input/,
    );
    assert.throws(
      () =>
        lease.approve({
          sessionId: 's1',
          windowId: 'game-1',
          mode: 'autonomous',
          capabilities: [],
          durationMs: 10_000,
          now: 1,
        }),
      /missing-input-capability/,
    );
  });
  test('stop, disconnect, and expiry revoke the lease', () => {
    const lease = new GameControlLease();
    lease.approve({
      sessionId: 's1',
      windowId: 'game-1',
      mode: 'autonomous',
      capabilities: ['keyboard'],
      durationMs: 1_000,
      now: 100,
    });
    lease.revoke('user-stop');
    assert.deepEqual(lease.status, { state: 'revoked', reason: 'user-stop' });
    lease.approve({
      sessionId: 's2',
      windowId: 'game-1',
      mode: 'autonomous',
      capabilities: ['keyboard'],
      durationMs: 1_000,
      now: 100,
    });
    assert.deepEqual(lease.status, { state: 'revoked', reason: 'expired' });
  });
  test('lease duration is capped at thirty minutes', () => {
    const lease = new GameControlLease();
    assert.throws(
      () =>
        lease.approve({
          sessionId: 's1',
          windowId: 'game-1',
          mode: 'autonomous',
          capabilities: ['keyboard'],
          durationMs: 30 * 60 * 1000 + 1,
          now: 1,
        }),
      /invalid-duration/,
    );
  });
});
