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

## Live voice companion

BigFish uses the DSH plugin's existing audio/TTS pipeline; it must not create a second speech engine or bypass the user's selected voice, volume, and notification settings.

### Voice behaviors

- **Speak every assistant reply:** reuse the completed-reply narration work in PR #1. The user can enable/disable automatic reading, choose the existing voice/volume, and decide whether replies are spoken while the DSH window is foregrounded. Do not speak duplicate completion banners and full replies.
- **Game danger callouts:** the local game observer emits compact, confidence-scored events (for example: enemy approaching, health critical, ammunition low). A priority speech queue speaks urgent warnings without waiting for the user to type. Deduplicate repeated alerts, apply a cooldown, and allow immediate mute/stop.
- **Live voice conversation:** microphone capture is opt-in and visibly indicated. Reuse DSH's existing speech/audio path where available for speech input and spoken responses. Use push-to-talk as the initial safe default; optional hands-free mode must have a clear mic indicator, mute control, and voice activity detection.
- **Text and speech stay synchronized:** every spoken assistant reply remains visible in the conversation. Voice input is transcribed into the same conversation; responses appear as text and are read aloud according to the user's settings.
- **Priority policy:** emergency gameplay warning > direct user voice response > ordinary assistant reply > low-priority status. A new urgent warning may interrupt low-priority narration, but not silently discard a user response.
- **No hidden cloud usage:** local speech recognition/TTS and local game analysis are preferred when configured. Cloud transcription or model calls require explicit selection and are included in the existing token/usage budget. When the budget is exhausted, degrade to local mode or pause cloud work.
- **Privacy:** never persist raw microphone audio by default. Store only user-approved transcripts or compact game events. Show microphone and capture status clearly.

### Voice acceptance criteria

1. A completed assistant message can be read aloud using the already selected DSH voice and volume.
2. While a game is running, a high-confidence danger event produces a concise spoken warning even if the user is not typing.
3. Repeated identical danger events are deduplicated and rate-limited.
4. The user can speak to BigFish during gameplay and receive both a visible reply and spoken response.
5. The user can mute the microphone, stop speech, disable automatic narration, or switch to push-to-talk immediately.
6. Minimize (`–`) does not stop the voice queue or game observer; closing the app or explicitly stopping the session does.
7. Local-only mode does not send microphone audio, game frames, or transcripts to a cloud model.

## Windows observer milestone

The first Windows observer foundation lives in `runtime/electron-helper/game-observer.js`. It is Windows-only, requires an explicit selected window source, lists window metadata, captures bounded thumbnails on a configurable 100–2000 ms interval, emits transient data URLs to an injected callback, and supports explicit stop/replacement. It does not write frames to disk. A stale capture from an earlier run cannot publish after a new observer generation starts.

Tests are in `scripts/tests/game-observer.test.mjs` and included in `npm run test:scripts` / `npm run test:ui`.

**Important limitation:** this is the observer engine foundation, not yet the complete user-facing feature. It is not yet wired to Electron IPC, a game-window picker, the DSH minimize/restore UI, or the game vision/learning pipeline. Electron thumbnail capture is best-effort and may return empty frames for minimized, protected, or exclusive-fullscreen windows. The next integration step must add explicit UI consent and IPC ownership, then validate real Windows 10/11 behavior. DSH UI minimize must not stop this observer; explicit Stop, host shutdown, or revoked consent must.

## Universal comment scanner — first implementation

Added `src/host/comment-scanner/universal-visible-scanner.ts` and tests.

- Uses a platform adapter registry for Douyin, Bilibili, Kuaishou, YouTube, Reddit and X, plus a generic semantic-DOM fallback for other websites.
- Reads only currently rendered/visible comment-like DOM elements after an explicit user scan action; supports repeat scans and deduplication for manually loaded/lazy-loaded comment batches.
- Bounds each scan to 500 candidates and each text to 4,000 characters; ignores hidden elements and broad page/article containers.
- Does not call undocumented/private APIs, bypass authentication/CAPTCHA, scrape hidden content, or evade rate limits.
- The output feeds the existing `analyzeCommentBatch()`, ChatGPT brief builder and human-reviewed Abuse Intelligence export adapter.

**Not yet wired into the DSH UI/content-script lifecycle:** this is the reusable collector core and adapter registry, not a finished all-sites browser extension. Platform selectors are best-effort and may change; unsupported client apps need accessibility/UI automation adapters or official/export interfaces. Cross-origin embedded frames, virtualized lists and dynamically rendered app surfaces need dedicated adapters and permission tests.

## SuSu TinyFish Zero self-hosted server connector

Added `src/host/servers/tinyfish-mcp.ts` and `tinyfish-mcp.test.ts`.

- Implements an MCP Streamable HTTP client for a user-configured self-hosted endpoint.
- Supports MCP initialize, initialized notification, tool discovery and tool calls.
- Supports optional bearer-token authentication, MCP session IDs, JSON and SSE responses, request timeouts and JSON-RPC error handling.
- Intended backend stack: SearXNG search, Crawl4AI extraction, Playwright/Chromium browser automation and Ollama/DeepSeek local analysis.
- No paid hosted TinyFish API is called; the endpoint must be the user's own server.

**Integration boundary:** this commit adds the transport client and configuration validation tests. The TinyFish Zero server itself is not present in this repository, and the connector is not yet registered in the DSH plugin UI/configuration or wired into BigFish tool routing. Server deployment, end-to-end MCP handshake/tool tests, and Windows/Linux runtime verification remain outstanding. The default example endpoint is `http://127.0.0.1:8766/mcp`; it is not assumed to be running.

## BigFish Neural Perception Engine — verified memory core

Added `src/host/game-agent/neural-memory.ts` and `neural-memory.test.ts`.

- Introduces multimodal episodic evidence records for vision, audio, text and action.
- Model observations enter as `candidate`; they are not returned by normal retrieval.
- Promotion to `verified` requires every evidence item to meet the configured confidence threshold and an explicit verification note.
- Rejected candidates remain distinguishable from verified experience.
- Evidence carries source ID, timestamp, model provenance and confidence; summaries and evidence counts are bounded.
- The in-memory index has a configurable maximum size and evicts oldest entries when full.

**Implementation boundary:** this is a tested memory policy/index foundation, not a trained neural network and not yet persisted or wired to the Windows observer, audio pipeline, game-learning store, or comment scanner. Confidence is a model-reported signal, not proof; human/independent verification remains required. Next work is persistence, retrieval integration and real model adapters.

## Vision and hearing perception foundation

Typed multimodal contracts are now in `src/host/game-agent/perception.ts`, with tests in `perception.test.ts`.

- Vision contract: bounded selected-game frames, scene classification, entity detections/bounding boxes, motion relation, HUD values, confidence and model provenance.
- Hearing contract: short PCM chunks from explicitly selected microphone/system-audio source, speech transcript, language and sound-event labels (gunshots, explosions, footsteps, alarms, etc.).
- Consent is session-bound and expires. Microphone capture requires explicit permission; sending microphone audio to a cloud model requires separate cloud-audio consent.
- Frame/audio validation bounds size, dimensions, sample rate, channels and chunk duration.
- Only compact observations are shaped for memory; raw media is not retained by this contract.

**Implementation boundary:** these are typed interfaces, validation and memory adapters, not installed vision/ASR neural models or OS capture pipelines. Windows Graphics Capture/DXGI, microphone/system-audio capture, OCR/object detection, VAD/ASR and model inference still need concrete adapters and Windows integration tests. No claim of live perception accuracy is made.

## SuSu Abuse Intelligence repository integration

The separate research repository is `sususgh/susu-abuse-intelligence` (private). BigFish now has an explicit export adapter, `toAbuseIntelligenceRecord()`, that emits fields compatible with its JSONL importer: `comment_id`, `text`, `source_type`, `source_url`, `created_at`, `context`, and `thread_id`, plus candidate labels and confidence.

- Supported source targets in the first collector design: authorized Douyin/Bilibili desktop/browser surfaces and other platforms, via permitted APIs, user-authorized exports or visible-page collection where allowed.
- The extension/desktop collector must not bypass login, CAPTCHA, access controls, privacy settings or platform rate limits.
- A user reviews each batch before export. Author identifiers are omitted by default; raw comment text and source evidence are kept distinct from model-generated analysis.
- Candidate labels are not training truth. The receiving repository's importer normalizes records and initializes them as `unreviewed`; independent human annotation is required before training.
- BigFish does not automatically write arbitrary collected content into the research repository. The authenticated repository sync/JSONL import action remains to be connected.

## Malicious-comment analysis handoff

The first reusable triage core is in `src/host/comment-analysis.ts`, with tests in `src/host/comment-analysis.test.ts`.

- Accepts bounded batches of comments from a future authorized browser/platform collector; preserves platform, original text, optional author label, timestamp, and validated HTTP(S) source URL.
- Adds heuristic signals for insults, explicit threats, harassment, hate, and spam. Ordinary criticism is left as `unclear` for human review rather than automatically labeled malicious.
- Confidence is a screening hint only. The system must not infer the author's identity, mental health, or unobserved intent.
- Produces a structured ChatGPT handoff brief that quotes the submitted comments as untrusted data and asks for evidence-based classification and non-escalatory response suggestions.
- No automatic replies, reports, bans, or public actions. The user must review and explicitly submit the selected comments.

**Integration boundary:** this commit provides the triage and prompt-building core only. It does not yet scrape arbitrary social-media pages, because platform DOMs/APIs and permissions differ. It also does not yet inject a message into the ChatGPT mobile/web conversation: DSH plugin code has no established authenticated ChatGPT conversation-send bridge in this repository. A visible review/“Send to ChatGPT” action must be connected to an authorized ChatGPT integration; until then the generated brief can be copied into ChatGPT manually. Do not silently upload comments or private profile data.

## Implementation status (2026-12-19)

- Implemented in this branch: consent-scoped `GameControlLease`; one-time QR challenge creation and redemption; direct DSH approval-request creation; shared approval-request lifecycle; local-first `GameLearningStore` for compact game outcomes with atomic JSON persistence; hourly cloud-token budget gate; unit tests for lease, pairing, learning persistence, and budget decisions.
- The learning store is wired into the DSH host and exposes a local plugin API: `GET /dsh-pet-7340/game-learning`, `GET /dsh-pet-7340/game-learning?gameId=<id>`, and `POST /dsh-pet-7340/game-learning/events` with a structured event (or an `event` object). It is ready to receive telemetry from a future desktop observer, but live game telemetry and a settings UI are not connected yet. It does not capture screenshots, infer aim from pixels, or train model weights.
- Implemented observer foundation and Electron IPC: Windows-only selected-window source listing and bounded thumbnail capture engine; main-process IPC list/start/status/stop; isolated preload methods and transient frame/state listeners; owner validation, single-owner enforcement, stop on owner destruction/helper shutdown; unit tests. The visible consent/window-picker UI and frame-to-vision/learning pipeline are not connected.
- Not implemented yet: desktop UI toggle and visible consent/window picker, QR rendering/scanner handoff, authenticated network transport, persistent device identity, verified minimized-window capture on Windows, game vision/telemetry-to-learning integration, OS input execution, live ChatGPT tool registration, autonomous game learning, game-event-to-priority-voice wiring, microphone streaming/STT integration, and voice-session UI.
- Pairing broker is currently an in-process foundation, not a network service. Its QR payload must be consumed only by the authenticated DSH pairing endpoint; do not expose the secret in logs or analytics.

### Electron observer IPC integration (2026-12-19)

- Added `runtime/electron-helper/main/game-observer-ipc.js` and registered it from the Electron helper main process.
- The preload bridge now exposes list/start/status/stop plus removable frame/state listeners to the helper renderer.
- IPC accepts calls only from a BrowserWindow owned by the helper. It validates that the selected source is currently available, enforces one observer owner, and rejects stop requests from a different sender.
- Frames are sent transiently to the owning helper window; this integration does not persist screenshots. The observer stops when its owner is destroyed or the helper begins quitting.
- Added IPC tests for sanitized window listing, rejecting unknown windows, and owner-only start/stop; included them in `npm run test:scripts`.

**Still pending:** a visible consent/window-picker UI must call these APIs; the current preload bridge is an integration surface, not a finished user-facing control. The Electron helper window is a pet overlay, so this does not yet provide the final DSH settings panel. No Windows 10/11 runtime test has been performed in this change, and minimized-game capture remains unverified.
 
## Delivery milestones

1. Consent/lease state machine, shared QR/direct-DSH pairing foundation, and local experience-store foundation. (Core modules implemented; UI and live integration pending.)
2. Authenticated desktop bridge and selected-window capture.
3. Typed keyboard/mouse/gamepad controller with reliable release.
4. DSH **Control computer** UI, QR rendering, and ChatGPT tool/action integration.
5. Vision/state extraction and live voice companion: priority danger callouts, microphone conversation, synchronized text/TTS, and local-first processing. Reuse the DSH voice work in PR #1 rather than introducing a duplicate TTS engine.
6. Connect verified game telemetry to game-specific memory, replay/evaluation, imitation learning, and optional reinforcement learning.

## Acceptance criteria

- No input is sent before explicit local approval.
- A stop action revokes the lease and releases every held input.
- Expired/disconnected sessions fail closed.
- The controller cannot target a different window without renewed approval.
- The user can see the active mode, target window, and remaining lease.
- The user can take over immediately without waiting for an AI turn.
