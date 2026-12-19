# BigFish Game Control

## Product contract

BigFish Game Control is a capability exposed by the DSH plugin. The user starts it from the ChatGPT conversation's **Control computer** action; the plugin does not silently take control merely because a game is detected.

The DSH desktop companion is the local execution endpoint. ChatGPT/BigFish sends typed, bounded actions through the authenticated DSH control bridge. The desktop companion captures the selected game window, reports frames/state, and executes permitted keyboard, pointer, or gamepad inputs.

## User flow

1. User invokes **Control computer** in the ChatGPT conversation.
2. DSH desktop companion displays the requesting session, target game/window, requested capabilities, and duration.
3. User explicitly approves on the computer. Approval creates a short-lived control lease.
4. While the lease is active, the agent may observe the selected game and issue typed input actions. It may not run arbitrary shell commands, read unrelated files, install software, or access unrelated windows.
5. The user can reclaim input at any time using a global emergency-stop hotkey or the desktop companion's Stop button. Stop revokes the lease immediately.
6. Lease expiry, companion disconnect, game-window change, or host shutdown also revokes control.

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

## Delivery milestones

1. Consent/lease state machine and emergency stop contract.
2. Authenticated desktop bridge and selected-window capture.
3. Typed keyboard/mouse/gamepad controller with reliable release.
4. Game companion overlay and ChatGPT tool/action integration.
5. Vision/state extraction and voice dialogue.
6. Game-specific memory, replay/evaluation, imitation learning, and optional reinforcement learning.

## Acceptance criteria

- No input is sent before explicit local approval.
- A stop action revokes the lease and releases every held input.
- Expired/disconnected sessions fail closed.
- The controller cannot target a different window without renewed approval.
- The user can see the active mode, target window, and remaining lease.
- The user can take over immediately without waiting for an AI turn.
