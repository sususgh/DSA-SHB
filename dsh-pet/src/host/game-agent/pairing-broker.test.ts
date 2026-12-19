import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GamePairingBroker } from './pairing-broker.ts';

describe('GamePairingBroker', () => {
  test('QR challenge is single-use and creates a pending approval request, not a control lease', () => {
    const broker = new GamePairingBroker();
    const qr = broker.createQrChallenge('pc-1', 100);
    const parsed = new URL(qr.payload);
    const request = broker.redeemQr({
      id: parsed.searchParams.get('id')!,
      computerId: parsed.searchParams.get('computer')!,
      secret: parsed.searchParams.get('secret')!,
      now: 101,
    });
    assert.equal(request.entrance, 'mobile-chatgpt-qr');
    assert.equal(request.computerId, 'pc-1');
    assert.throws(
      () =>
        broker.redeemQr({
          id: qr.id,
          computerId: 'pc-1',
          secret: parsed.searchParams.get('secret')!,
          now: 102,
        }),
      /pairing-challenge-invalid/,
    );
    assert.equal(broker.consumeApprovalRequest(request.id, 103).id, request.id);
    assert.throws(() => broker.consumeApprovalRequest(request.id, 104), /approval-request-expired/);
  });

  test('QR redemption rejects wrong secret, wrong computer, and expired challenges', () => {
    const broker = new GamePairingBroker();
    const qr = broker.createQrChallenge('pc-1', 100);
    assert.throws(
      () => broker.redeemQr({ id: qr.id, computerId: 'pc-1', secret: 'wrong', now: 101 }),
      /pairing-secret-invalid/,
    );
    assert.throws(
      () => broker.redeemQr({ id: qr.id, computerId: 'pc-2', secret: 'anything', now: 101 }),
      /computer-mismatch/,
    );
    assert.throws(
      () => broker.redeemQr({ id: qr.id, computerId: 'pc-1', secret: 'anything', now: qr.expiresAt }),
      /pairing-challenge-invalid/,
    );
  });

  test('direct DSH request uses the same approval request lifecycle without QR', () => {
    const broker = new GamePairingBroker();
    const request = broker.createDshRequest('pc-2', 500);
    assert.equal(request.entrance, 'dsh-plugin');
    assert.equal(broker.consumeApprovalRequest(request.id, 501).entrance, 'dsh-plugin');
  });
});
