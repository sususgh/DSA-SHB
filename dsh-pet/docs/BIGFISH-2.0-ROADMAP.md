# BigFish 2.0 — Desktop Companion

BigFish is the animated desktop pet, upgraded into a session-based AI companion. The
pet window is the visible presence; the Electron helper and standalone app own
its desktop lifecycle. DSH integration is an optional host, not a requirement for
the standalone companion to remain open.

## Phase 1 — Independent desktop lifecycle

The repository already contains an independent Electron app entry (src/app/main.ts),
a standalone launcher/build path, a tray menu, and platform login-item support.
The DSH-hosted helper remains tied to its host process; users who need the pet to
outlive DSH should run the standalone app rather than expecting the hosted helper
to survive its owner.

Acceptance criteria:

- The standalone app opens the animated pet without opening the DSH main window.
- Closing or minimizing DSH does not terminate the standalone app.
- The pet can be hidden/restored from its tray icon.
- Login startup is opt-in and its state is read back from the operating system.
- Windows 10 and Windows 11 require real-machine validation; CI alone is not proof.

## Phase 2 — BigFish session capability core

runtime/electron-helper/main/bigfish-runtime.js is the first runtime foundation.
It exposes explicit, session-only capability flags for screen observation,
microphone, system audio, background learning, and input control.

Safety invariants:

- Every capability defaults to off on every launch.
- Changes are explicit IPC requests from a helper-owned pet window.
- Capability state is not persisted between sessions.
- Stop-all and helper shutdown revoke every capability.
- This controller does not itself capture media or inject input. Each adapter must
  check the controller before performing sensitive work.

## Later phases

1. Connect the pet UI to capability controls and show a persistent visible indicator.
2. Connect selected-window frames to a real vision provider, with bounded sampling.
3. Add push-to-talk and opt-in system-audio event detection.
4. Integrate verified episodic memory and user-reviewed learning.
5. Add input actions only behind a short-lived, visible, revocable control lease.

## Current implementation boundary

The capability controller and its IPC contract are implemented and unit-tested.
The UI controls, visible permission indicator, actual vision/audio providers,
persistent verified memory integration, and Windows 10/11 end-to-end acceptance
tests are not yet complete. Do not describe those later phases as shipped.
