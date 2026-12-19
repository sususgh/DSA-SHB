/**
 * Consent lease for BigFish game input.
 *
 * A lease is created only after explicit local approval. It is scoped to one
 * game window, one mode, a finite lifetime, and a fixed set of input capabilities.
 * The desktop bridge must call assertAllowed before every input and release all
 * held inputs whenever revoke/expiry/disconnect is observed.
 */
export type GameControlMode = 'observe' | 'assist' | 'autonomous';
export type GameInputCapability = 'keyboard' | 'pointer' | 'gamepad';

export interface GameControlGrant {
  readonly sessionId: string;
  readonly windowId: string;
  readonly mode: GameControlMode;
  readonly capabilities: readonly GameInputCapability[];
  readonly approvedAt: number;
  readonly expiresAt: number;
}

export type GameControlStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'active'; readonly grant: GameControlGrant }
  | { readonly state: 'revoked'; readonly reason: 'user-stop' | 'expired' | 'disconnect' | 'window-changed' };

const MAX_LEASE_MS = 30 * 60 * 1000;

export class GameControlLease {
  declare private currentStatus: GameControlStatus;

  constructor() {
    this.currentStatus = { state: 'idle' };
  }

  get status(): GameControlStatus {
    this.expireIfNeeded(Date.now());
    return this.currentStatus;
  }

  /** Called only by the trusted local approval UI, never by a remote model request. */
  approve(input: {
    sessionId: string;
    windowId: string;
    mode: GameControlMode;
    capabilities: readonly GameInputCapability[];
    durationMs: number;
    now?: number;
  }): GameControlGrant {
    const now = input.now ?? Date.now();
    if (!input.sessionId.trim() || !input.windowId.trim()) throw new Error('invalid-session');
    if (!Number.isFinite(input.durationMs) || input.durationMs < 1000 || input.durationMs > MAX_LEASE_MS) {
      throw new Error('invalid-duration');
    }
    if (input.mode === 'observe' && input.capabilities.length) throw new Error('observe-mode-has-no-input');
    const allowed = new Set<GameInputCapability>(['keyboard', 'pointer', 'gamepad']);
    const capabilities = [...new Set(input.capabilities)];
    if (capabilities.some((capability) => !allowed.has(capability))) throw new Error('invalid-capability');
    if (input.mode === 'autonomous' && capabilities.length === 0) throw new Error('missing-input-capability');
    const grant: GameControlGrant = Object.freeze({
      sessionId: input.sessionId,
      windowId: input.windowId,
      mode: input.mode,
      capabilities: Object.freeze(capabilities),
      approvedAt: now,
      expiresAt: now + input.durationMs,
    });
    this.currentStatus = { state: 'active', grant };
    return grant;
  }

  /** Validate each input against the live lease, mode, target window, and capability. */
  assertAllowed(input: {
    sessionId: string;
    windowId: string;
    capability?: GameInputCapability;
    now?: number;
  }): GameControlGrant {
    this.expireIfNeeded(input.now ?? Date.now());
    if (this.currentStatus.state !== 'active') throw new Error('control-not-active');
    const grant = this.currentStatus.grant;
    if (grant.sessionId !== input.sessionId) throw new Error('session-mismatch');
    if (grant.windowId !== input.windowId) {
      this.revoke('window-changed');
      throw new Error('window-mismatch');
    }
    if (input.capability && (grant.mode !== 'autonomous' || !grant.capabilities.includes(input.capability))) {
      throw new Error('capability-not-granted');
    }
    return grant;
  }

  revoke(reason: 'user-stop' | 'disconnect' | 'window-changed' = 'user-stop'): void {
    this.currentStatus = { state: 'revoked', reason };
  }

  private expireIfNeeded(now: number): void {
    if (this.currentStatus.state === 'active' && now >= this.currentStatus.grant.expiresAt) {
      this.currentStatus = { state: 'revoked', reason: 'expired' };
    }
  }
}
