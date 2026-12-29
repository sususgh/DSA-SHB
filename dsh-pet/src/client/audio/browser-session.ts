/**
 * Complete browser-side BigFish auditory runtime factory.
 *
 * The UI should keep one returned session instance for the lifetime of the
 * toggle: start on enable, stop on disable, and render getState()/onState.
 */
import { createContinuousAuditorySession, type AuditoryState } from './continuous-listener.ts';
import {
  createBrowserMicrophoneCapture,
  type MicrophoneDiagnostics,
} from './browser-microphone.ts';
import { createDshAuditoryAdapters } from './dsh-auditory-adapters.ts';

export function createBrowserAuditorySession(options: {
  readonly deviceId?: string;
  readonly onState?: (state: AuditoryState, detail?: string) => void;
  readonly onMicrophoneLevel?: (diagnostics: MicrophoneDiagnostics) => void;
  readonly onMicrophoneDiagnostic?: (message: string) => void;
} = {}) {
  const adapters = createDshAuditoryAdapters({ onState: options.onState });
  return createContinuousAuditorySession({
    ...adapters,
    capture: createBrowserMicrophoneCapture({
      deviceId: options.deviceId,
      onLevel: options.onMicrophoneLevel,
      onDiagnostic: options.onMicrophoneDiagnostic,
    }),
  });
}
