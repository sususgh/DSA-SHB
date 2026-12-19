import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export type PairingEntrance = 'mobile-chatgpt-qr' | 'dsh-plugin';
export interface PairingChallenge {
  readonly id: string;
  readonly computerId: string;
  readonly code: string;
  readonly payload: string;
  readonly expiresAt: number;
}
export interface PairingRequest {
  readonly id: string;
  readonly entrance: PairingEntrance;
  readonly computerId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}
interface PendingChallenge extends PairingChallenge {
  readonly secretHash: string;
  consumed: boolean;
}

/**
 * One-time QR pairing broker. Pairing authenticates a requesting session only;
 * it never creates a GameControlLease or grants OS input permission.
 */
export class GamePairingBroker {
  declare private pending: Map<string, PendingChallenge>;
  declare private requests: Map<string, PairingRequest>;

  constructor() {
    this.pending = new Map<string, PendingChallenge>();
    this.requests = new Map<string, PairingRequest>();
  }

  createQrChallenge(computerId: string, now = Date.now()): PairingChallenge {
    if (!computerId.trim()) throw new Error('invalid-computer-id');
    this.prune(now);
    const id = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const code = randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = now + 2 * 60 * 1000;
    const payload = `bigfish://pair?computer=${encodeURIComponent(computerId)}&id=${id}&secret=${secret}`;
    const challenge: PendingChallenge = {
      id,
      computerId,
      code,
      payload,
      expiresAt,
      secretHash: createHash('sha256').update(secret).digest('hex'),
      consumed: false,
    };
    this.pending.set(id, challenge);
    return Object.freeze({ id, computerId, code, payload, expiresAt });
  }

  /** Called by the authenticated DSH bridge after the mobile client presents the QR secret. */
  redeemQr(input: { id: string; computerId: string; secret: string; now?: number }): PairingRequest {
    const now = input.now ?? Date.now();
    const item = this.pending.get(input.id);
    if (!item || item.consumed || now >= item.expiresAt) throw new Error('pairing-challenge-invalid');
    if (item.computerId !== input.computerId) throw new Error('computer-mismatch');
    const supplied = Buffer.from(createHash('sha256').update(input.secret).digest('hex'));
    const expected = Buffer.from(item.secretHash);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new Error('pairing-secret-invalid');
    }
    item.consumed = true;
    const request: PairingRequest = Object.freeze({
      id: randomUUID(),
      entrance: 'mobile-chatgpt-qr',
      computerId: item.computerId,
      createdAt: now,
      expiresAt: now + 5 * 60 * 1000,
    });
    this.requests.set(request.id, request);
    this.pending.delete(item.id);
    return request;
  }

  /** Direct DSH entry uses the same approval path; it does not need a QR challenge. */
  createDshRequest(computerId: string, now = Date.now()): PairingRequest {
    if (!computerId.trim()) throw new Error('invalid-computer-id');
    const request: PairingRequest = Object.freeze({
      id: randomUUID(),
      entrance: 'dsh-plugin',
      computerId,
      createdAt: now,
      expiresAt: now + 5 * 60 * 1000,
    });
    this.requests.set(request.id, request);
    return request;
  }

  consumeApprovalRequest(id: string, now = Date.now()): PairingRequest {
    const request = this.requests.get(id);
    if (!request || now >= request.expiresAt) throw new Error('approval-request-expired');
    this.requests.delete(id);
    return request;
  }

  private prune(now: number): void {
    for (const [id, item] of this.pending) if (item.expiresAt <= now || item.consumed) this.pending.delete(id);
    for (const [id, item] of this.requests) if (item.expiresAt <= now) this.requests.delete(id);
  }
}
