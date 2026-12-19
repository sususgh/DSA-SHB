# BigFish Game Control

## Product contract

BigFish Game Control is a capability exposed by the DSH plugin. It has **two user-facing control entrances** backed by one shared control core:

1. **Mobile ChatGPT QR entrance:** the DSH desktop companion displays a short-lived pairing QR code. The user scans it from the ChatGPT app on their phone, confirms the matching session, and then uses ChatGPT to observe/control the approved computer session.
2. **DSH plugin entrance:** the user starts control directly from the DSH plugin conversation/interface on the computer. The plugin requests the same local approval and then sends typed actions through the same control core.

Neither entrance bypasses local consent. QR pairing proves possession of the pairing challenge; it does not itself grant computer-control permission. The user must approve the device/session, target game window, mode, capabilities, and duration on the computer. Both entrances create the same approval-request type and, after local approval, the same short-lived control lease and authenticated DSH control bridge. The DSH desktop **Control computer** switch starts the direct entrance and does not require scanning.

The DSH desktop companion is the local execution endpoint. It captures the selected game window, reports frames/state, and executes permitted keyboard, pointer, or gamepad inputs. The two entrances must not create separate input drivers, permission stores, or memory systems.

## User flows

### Entrance A — mobile ChatGPT QR pairing

1. User opens the DSH desktop companion and selects **Pair with mobile ChatGPT**.
2. The companion displays a one-time QR challenge and a human-readable short pairing code. The challenge is random, single-use, bound to this computer/session, and expires quickly.
3. User scans the QR code using ChatGPT on the phone and confirms the displayed computer/session identity.
4. The computer displays the requesting phone session, target game/window, requested capabilities, and duration. The user explicitly approves locally; QR scanning alone never authorizes control.
5. ChatGPT on the phone sends typed, bounded actions through the authenticated DSH bridge while the lease remains active.

### Entrance B — direct DSH plugin control

1. User invokes **Control computer** from the DSH plugin interface/conversation.
2. The DSH desktop companion displays the requesting plugin session, target game/window, requested capabilities, and duration.
3. User explicitly approves on the computer. Approval creates a short-lived control lease.
4. The plugin sends typed, bounded actions through the same authenticated DSH bridge.

### Shared session lifecycle

1. While the lease is active, the agent may observe the selected game and issue only approved typed input actions. It may not run arbitrary shell commands, read unrelated files, install software, or access unrelated windows.
2. The user can reclaim input at any time using a global emergency-stop hotkey or the desktop companion's Stop button. Stop revokes the lease immediately for either entrance.
3. Lease expiry, companion disconnect, game-window change, or host shutdown also revokes control.

## Control modes

- Observe: capture the selected game window; no input.
- Assist: observe and suggest actions; user performs inputs.
- Autonomous: execute allowed game inputs within the approved game window.

The user chooses the mode and duration at approval time. Autonomous mode is not a blanket grant over the whole computer.

## Initial technical boundaries

- Capture: Windows Graphics Capture / DXGI window capture, with explicit window selection.
- Input: Windows SendInput or supported gamepad APIs, scoped to the selected game session.
- Transport: authenticated local DSH desktop bridge; never expose the control endpoint to the public internet.
- Commands: typed actions only (key down/up, pointer move/button, gamepad state, stop); no arbitrary command execution.
- Reliability: heartbeat, bounded action duration, focus/window validation, input release on every error/disconnect, and a hard stop path independent of the model.
- Compatibility: ordinary single-player games first. Do not inject into game processes, patch memory, bypass anti-cheat, or automate online competitive play where prohibited.

## Learning loop

Game Vision -> state estimate -> planner -> typed action -> observed result -> evaluation -> game-specific memory.

Game-specific memories are stored separately from personal/shared conversational memory. The learner records verified observations, action/outcome pairs, confidence, game/version/window identity, and provenance. It must not treat a failed guess as a fact. Model training is a later opt-in phase; experience logging and retrieval are not themselves neural-network training.

## Implementation status (2026-12-19)

- Implemented in this branch: consent-scoped `GameControlLease`; one-time QR challenge creation and redemption; direct DSH approval-request creation; shared approval-request lifecycle; local-first `GameLearningStore` for compact game outcomes with atomic JSON persistence; hourly cloud-token budget gate; unit tests for lease, pairing, learning persistence, and budget decisions.
- The learning store is wired into the DSH host and exposes a local plugin API: `GET /dsh-pet-7340/game-learning`, `GET /dsh-pet-7340/game-learning?gameId=<id>`, and `POST /dsh-pet-7340/game-learning/events` with a structured event (or an `event` object). It is ready to receive telemetry from a future desktop observer, but live game telemetry and a settings UI are not connected yet. It does not capture screenshots, infer aim from pixels, or train model weights.
- Not implemented yet: desktop UI toggle, QR rendering/scanner handoff, authenticated network transport, persistent device identity, Windows game-window capture, OS input execution, live ChatGPT tool registration, telemetry-to-learning integration, and autonomous game learning.
- Pairing broker is currently an in-process foundation, not a network service. Its QR payload must be consumed only by the authenticated DSH pairing endpoint; do not expose the secret in logs or analytics.

## Delivery milestones

1. Consent/lease state machine, shared QR/direct-DSH pairing foundation, and local experience-store foundation. (Core modules implemented; UI and live integration pending.)
2. Authenticated desktop bridge and selected-window capture.
3. Typed keyboard/mouse/gamepad controller with reliable release.
4. DSH **Control computer** UI, QR rendering, and ChatGPT tool/action integration.
5. Vision/state extraction and voice dialogue, with local-first analysis and explicit cloud-token budgets.
6. Connect verified game telemetry to game-specific memory, replay/evaluation, imitation learning, and optional reinforcement learning.

## Acceptance criteria

- No input is sent before explicit local approval.
- A stop action revokes the lease and releases every held input.
- Expired/disconnected sessions fail closed.
- The controller cannot target a different window without renewed approval.
- The user can see the active mode, target window, and remaining lease.
- The user can take over immediately without waiting for an AI turn.
