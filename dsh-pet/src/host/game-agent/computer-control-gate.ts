/**
 * Local-consent gate for the ChatGPT computer-control bridge.
 *
 * The bridge starts locked. Only the local control UI may activate or revoke
 * a session; remote requests can never turn this gate on.
 */
export type ComputerCapability =
  | 'screen:read'
  | 'pointer:control'
  | 'keyboard:control'
  | 'window:manage'
  | 'files:read'
  | 'files:write'
  | 'process:manage'
  | 'terminal:execute';

export type ComputerActionRisk = 'normal' | 'high';
export type ComputerControlStatus =
  | { readonly state: 'disabled' }
  | {
      readonly state: 'enabled';
      readonly sessionId: string;
      readonly deviceId: string;
      readonly capabilities: readonly ComputerCapability[];
      readonly enabledAt: number;
    };

export interface ComputerActionRequest {
  readonly sessionId: string;
  readonly deviceId: string;
  readonly capability: ComputerCapability;
  readonly risk: ComputerActionRisk;
  readonly actionId: string;
}

export type ComputerActionDecision =
  | { readonly allowed: true; readonly requiresConfirmation: false }
  | { readonly allowed: true; readonly requiresConfirmation: true; readonly reason: 'high-risk-action' };

const ALL_CAPABILITIES: readonly ComputerCapability[] = Object.freeze([
  'screen:read',
  'pointer:control',
  'keyboard:control',
  'window:manage',
  'files:read',
  'files:write',
  'process:manage',
  'terminal:execute',
]);

/**
 * A locally toggled, all-capabilities session. Enabling this gate does not
 * itself create a network connection or execute an OS action.
 */
export class ComputerControlGate {
  declare private current: ComputerControlStatus;

  constructor() {
    this.current = { state: 'disabled' };
  }

  get status(): ComputerControlStatus {
    return this.current;
  }

  /** Invoke only from an explicit local UI action, never from a remote request. */
  enableLocally(input: { sessionId: string; deviceId: string; now?: number }): ComputerControlStatus {
    if (!input.sessionId.trim() || !input.deviceId.trim()) throw new Error('invalid-control-session');
    this.current = Object.freeze({
      state: 'enabled',
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      capabilities: ALL_CAPABILITIES,
      enabledAt: input.now ?? Date.now(),
    });
    return this.current;
  }

  /** Every tool invocation must pass this check immediately before execution. */
  authorize(request: ComputerActionRequest): ComputerActionDecision {
    if (this.current.state !== 'enabled') throw new Error('computer-control-disabled');
    if (request.sessionId !== this.current.sessionId) throw new Error('computer-control-session-mismatch');
    if (request.deviceId !== this.current.deviceId) throw new Error('computer-control-device-mismatch');
    if (!this.current.capabilities.includes(request.capability)) throw new Error('computer-capability-not-granted');
    if (!request.actionId.trim()) throw new Error('invalid-action-id');
    if (request.risk === 'high') {
      return { allowed: true, requiresConfirmation: true, reason: 'high-risk-action' };
    }
    return { allowed: true, requiresConfirmation: false };
  }

  /** Local OFF switch, host shutdown, or connection loss must call revoke. */
  revoke(reason: 'user-disabled' | 'host-stopped' | 'connection-lost' = 'user-disabled'): void {
    void reason;
    this.current = { state: 'disabled' };
  }
}
