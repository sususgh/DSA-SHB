# BigFish Auditory Neural Loop

Status: implementation brief for `feat/bigfish-auditory-neural-loop`.

## Product behavior

Opening **听觉神经** starts one explicit, user-visible listening session. It must not be a one-shot dictation button. The session owns microphone capture, continuous speech recognition, optional ambient/game-audio capture, DSH handoff, reply playback, and cleanup. The visual recognition pipeline is out of scope and must remain unchanged.

## Required pipeline

```text
User enables 听觉神经
  -> request microphone permission and show live state
  -> capture short overlapping audio windows with back-pressure
  -> speech ASR + optional music/audio event recognition
  -> de-duplicate partial/final transcripts and classify events
  -> send structured evidence to the active DSH desktop conversation
  -> if no active conversation is available, open/create a DSH conversation surface
  -> DSH analyzes using the user's existing model/API configuration
  -> receive assistant response events
  -> TTS reads the actionable response aloud
  -> continue listening until user pauses/stops or permission/device is lost
```

## Interaction requirements

- States: `idle`, `requesting-permission`, `listening`, `processing`, `waiting-for-dsh`, `speaking`, `paused`, `error`.
- The UI must show microphone/device, listening indicator, current transcript, last handoff, and actionable error text.
- A stop/pause control is mandatory. Never capture audio before explicit user activation.
- Do not silently swallow permission denial, missing ASR provider, missing AcoustID key, missing `fpcalc`, DSH session loss, or TTS playback rejection.
- Prevent overlapping ASR jobs; bound queued audio and drop stale windows with a visible diagnostic rather than growing memory indefinitely.
- Avoid echo feedback: pause or gate microphone capture while BigFish TTS is playing, then resume after playback ends.
- Debounce repeated transcript fragments and avoid sending the same final transcript twice.

## DSH integration

- Reuse the existing DSH-native session ingress, not a second model client or independent API key.
- Existing host ingress: `POST /bigfish/chat` and `sendToActiveSession`.
- Existing incremental event feed: `GET /bigfish/events?after=<cursor>`.
- Existing ASR route: `POST /voice/hear`; provider catalog: `GET /voice/hear-providers`.
- Existing TTS route: `POST /voice/speak`.
- The desktop conversation surface should receive text plus supported image attachments when available. Do not invent a new conversation history store.
- If the active session is missing, use the DSH client's supported conversation-opening/creation API; do not silently fall back to a pet-only chat.

## Audio and game support

- Keep music fingerprint matching as one optional recognition strategy, not the only audio understanding path. Chromaprint/AcoustID can identify known recordings but cannot classify arbitrary speech, game effects, or unmatched tracks.
- For unmatched music and game audio, send bounded audio-derived features/transcript/event descriptions to the configured DSH model for analysis. Never fabricate a song title.
- For game help, package the recognized game context, current question/transcript, and available screenshot attachment into one DSH-native analysis request. Keep the existing visual pipeline untouched.
- DSH should return a concise diagnosis, confidence/uncertainty, and step-by-step player actions. BigFish speaks that response through the existing TTS service.

## Security, privacy, and reliability

- Explicit opt-in for every listening session; clear indicator while capture is active.
- No raw audio persistence by default. Keep only the minimum transient buffer needed for recognition.
- Stop capture and release tracks/audio contexts on stop, page unload, permission revocation, or device failure.
- Use bounded payloads, request timeouts, cancellation, and retry only for transient failures.
- Do not send audio or transcripts to a new third-party endpoint. Use configured ASR/DSH services already selected by the user.

## Acceptance tests

1. Enabling 听觉神经 requests permission and visibly transitions to listening; denial shows a readable error.
2. Spoken Chinese is transcribed in multiple consecutive windows and each final segment is handed to the active DSH session once.
3. DSH replies arrive through the event feed and are spoken aloud; microphone echo does not create an infinite feedback loop.
4. With no active DSH session, the client opens/creates a supported DSH conversation or shows a clear recoverable error.
5. Audio/music recognition works when optional fingerprint dependencies are present; missing dependencies and unmatched tracks produce distinct, actionable results.
6. Game question + screenshot can be sent together to DSH and the spoken response contains a practical action plan.
7. Stop, permission revocation, device disconnect, timeout, and plugin disposal release all capture resources.
8. Existing visual recognition tests and behavior remain unchanged.

## Music recognition reliability update

- Reduced the minimum fingerprint clip duration from 8 seconds to 5 seconds so short clips from the continuous listening path are not rejected solely for being shorter than the previous threshold.
- Missing `fpcalc`/Chromaprint, fingerprint timeout, AcoustID configuration, catalog HTTP errors, malformed catalog responses, and genuine no-match results are now represented separately. Engine failures must not be reported as "song not found".
- The route returns actionable engine diagnostics and logs the failing stage. A no-match remains a no-match; the recognizer must never invent a song title.
- This remains a fingerprint + AcoustID recording matcher. It does **not** yet implement Tencent's proprietary QQ Music recognition service or a Lyra-trained cover/embedding model. Lyra public datasets are research data, not a drop-in production recognition engine.
- Next implementation stage: add a genuine alternate recognition backend for cover/live/humming clips, validate its model license and runtime, then connect a music-analysis model and the existing ACE-Step singing provider. Recognition, feature analysis, memory learning, and full-song generation must remain separate observable stages.

## Current branch implementation snapshot

- Added a browser microphone adapter using `getUserMedia` and five-second mono PCM16 WAV chunks at 16 kHz, matching the existing host ASR contract.
- Added browser transport adapters for the existing `/voice/hear`, `/bigfish/chat`, `/bigfish/events`, and `/voice/speak` routes. No second model API or key is introduced.
- Added a runtime factory that composes microphone capture, the DSH transport, and the continuous session controller.
- Added a WAV-header unit test. The browser runtime is not yet wired to an enabled/disabled control in the DSH UI; no-active-session creation/opening is also not implemented. Automated test execution and Windows microphone validation remain outstanding.

## Microphone hardware and signal diagnostics

The browser microphone adapter must distinguish a live device from a live signal:
- Enumerate audio-input devices and show a useful label when the browser exposes one.
- Map permission denial, missing devices, busy/unreadable devices, and device disconnection to separate actionable messages.
- Measure RMS and peak input level on every audio callback and expose a live meter callback to the UI.
- If the track is acquired but no signal is detected after the startup grace period, show a "microphone connected, no input signal" diagnostic. Do not treat this as successful speech recognition.
- Expose mute state, device label, and actual AudioContext sample rate for diagnostics.
- The UI should show four independent stages: device/permission, live input level, ASR result, and DSH handoff/reply. A moving waveform must be driven by measured input samples, not by an animation timer.

The current browser adapter exports `listMicrophoneDevices()`, `measureInputLevel()`, and `MicrophoneDiagnostics`. Its factory forwards `onMicrophoneLevel` and `onMicrophoneDiagnostic` callbacks for the UI to render. A no-signal timeout is diagnostic only; it does not claim that the hardware is broken. The user must still verify the selected input device and operating-system microphone settings.

## Implementation boundary

This document is the acceptance contract, not a claim that the runtime implementation or real-device verification is complete. A release must wait for implementation, automated tests, Windows desktop integration tests, and a real microphone/game-audio smoke test.
