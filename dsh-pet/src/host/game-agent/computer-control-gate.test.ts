import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ComputerControlGate } from './computer-control-gate.ts';

describe('ComputerControlGate', () => {
  test('starts disabled and rejects remote actions until local enable', () => {
    const gate = new ComputerControlGate();
    assert.deepEqual(gate.status, { state: 'disabled' });
    assert.throws(
      () =>
        gate.authorize({
          sessionId: 'session-1',
          deviceId: 'pc-1',
          capability: 'screen:read',
          risk: 'normal',
          actionId: 'read-screen',
        }),
      /computer-control-disabled/,
    );
  });

  test('local enable grants the complete computer-control capability set', () => {
    const gate = new ComputerControlGate();
    const status = gate.enableLocally({ sessionId: 'session-1', deviceId: 'pc-1', now: 100 });
    assert.equal(status.state, 'enabled');
    if (status.state !== 'enabled') return;
    assert.equal(status.enabledAt, 100);
    assert.deepEqual(status.capabilities, [
      'screen:read',
      'pointer:control',
      'keyboard:control',
      'window:manage',
      'files:read',
      'files:write',
      'process:manage',
      'terminal:execute',
    ]);
  });

  test('rejects requests from a different session or computer', () => {
    const gate = new ComputerControlGate();
    gate.enableLocally({ sessionId: 'session-1', deviceId: 'pc-1' });
    const request = {
      sessionId: 'session-2',
      deviceId: 'pc-1',
      capability: 'screen:read' as const,
      risk: 'normal' as const,
      actionId: 'read-screen',
    };
    assert.throws(() => gate.authorize(request), /session-mismatch/);
    assert.throws(() => gate.authorize({ ...request, sessionId: 'session-1', deviceId: 'pc-2' }), /device-mismatch/);
  });

  test('requires a separate confirmation for high-risk actions', () => {
    const gate = new ComputerControlGate();
    gate.enableLocally({ sessionId: 'session-1', deviceId: 'pc-1' });
    assert.deepEqual(
      gate.authorize({
        sessionId: 'session-1',
        deviceId: 'pc-1',
        capability: 'terminal:execute',
        risk: 'high',
        actionId: 'install-software',
      }),
      { allowed: true, requiresConfirmation: true, reason: 'high-risk-action' },
    );
  });

  test('revocation immediately blocks subsequent actions', () => {
    const gate = new ComputerControlGate();
    gate.enableLocally({ sessionId: 'session-1', deviceId: 'pc-1' });
    gate.revoke('user-disabled');
    assert.deepEqual(gate.status, { state: 'disabled' });
    assert.throws(
      () =>
        gate.authorize({
          sessionId: 'session-1',
          deviceId: 'pc-1',
          capability: 'pointer:control',
          risk: 'normal',
          actionId: 'move-pointer',
        }),
      /computer-control-disabled/,
    );
  });
});
