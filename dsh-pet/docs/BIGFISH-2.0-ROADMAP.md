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

## Implemented in the control-center slice

- Add a visible BigFish 2.0 console to the desktop pet context menu.
- Show session permission state and explicit per-capability controls.
- Keep system audio, background learning, and input control visibly marked as not connected.
- Gate game-window listing and continuous game capture behind the screen-observation permission.
- Stop the game observer immediately when screen-observation permission is revoked or all permissions are stopped.
- Add an explicit action to send a one-time desktop screenshot or the latest selected-game frame into the existing multimodal chat dialog.
- Gate push-to-talk on the microphone permission. Speech recognition continues to use the existing chat microphone path.

## Remaining work — not shipped

1. Implement a system-audio capture and event-classification adapter with explicit source selection.
2. Integrate a verified episodic-memory store and a user-reviewed learning worker; the existing chat memory is not equivalent to this.
3. Implement a real input-control adapter with a short-lived visible control lease and emergency stop.
4. Add integration tests for permission revocation, panel lifecycle, and frame-to-chat handoff.
5. Build and verify Windows 10/11 installers and test DSH-close versus standalone lifecycle on real machines.

The visible control console and the screen/microphone paths are now wired to existing desktop capabilities. System audio, autonomous learning, keyboard/mouse execution, and real-machine acceptance remain incomplete and must not be described as shipped.
