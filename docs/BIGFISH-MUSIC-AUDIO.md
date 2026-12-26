# BigFish Music & Audio

## Current implementation

The BigFish 2.0 console now has a music workflow that reuses the existing desktop audio capture and configured DSH speech-recognition provider:

- The user explicitly selects a desktop audio source and starts a five-second capture.
- The captured audio is sent to the existing `POST /voice/hear` endpoint. The audio is processed in memory and is not written to neural memory.
- The recognized text is shown in the console and sent to the active DSH native conversation. Music clue analysis is performed by the current DSH model; it must say when the text is insufficient to identify a track.
- A separate action sends an original-song brief into the active DSH native conversation, requesting new lyrics, song structure, BPM, key, chord progression, and a melody sketch.
- Neither action claims to perform audio fingerprint matching or generate a sung audio file.

## Continuous BigFish perception (in progress)

The BigFish 2.0 console now has opt-in continuous visual and system-audio loops:

- **Live vision:** after the user selects a screen/window and enables screen-observation permission, the console starts the existing desktop observer and sends the latest frame plus a structured analysis request to the active DSH native conversation every five seconds. This covers the selected game, browser, streaming, webpage, comment view, or desktop surface; it is not restricted to games. The user can stop it at any time. Revoking screen permission or closing the console clears the loop.
- **Live audio:** after the user selects an audio source and enables system-audio permission, the console captures five-second chunks on a seven-second cadence, reuses the existing `/voice/hear` speech-recognition service, and sends recognized text with a request to classify speech/music clues and summarize them into the active DSH native conversation. The user can stop it; revoking audio permission or closing the console clears the loop. This is chunked transcription, not full acoustic music understanding.
- **Conversation destination:** these loops currently reuse the latest active DSH native conversation. Automatic creation of a separate new DSH chat for each observation topic is not implemented because the current plugin bridge only exposes sending to an already active Agent session.
- **Continuous spoken narration:** not yet wired to an event-driven analysis stream. Assistant responses are visible in the DSH chat; hands-free spoken progress narration still requires a host playback/streaming bridge.
- **Music learning and singing:** speech transcription may expose lyrics or spoken clues, but it does not identify a track reliably, isolate accompaniment, or create a sung performance. Full music understanding needs an authorized music recognition/audio analysis provider; singing with accompaniment needs a configured licensed music-generation provider and an authorized BigFish voice. The existing song provider contract is not itself a connected service.

The loops deliberately send bounded, periodic updates rather than every captured frame/chunk, to avoid flooding the DSH conversation and consuming unbounded model/API usage. They only process the source explicitly selected by the user and require the corresponding capability permission to remain enabled.

## Unattended skill learning

The BigFish console includes a separate **Unattended skill evolution** control:

- It requires the DSH desktop client to remain open, an active native DSH conversation, and an explicit user confirmation that DSH computer-control capability is enabled. The Helper renews a 30-second consent lease every 10 seconds; closing the Helper or losing the active session stops the worker when the lease expires.
- Research is delegated to the currently active DSH Agent and only the public web search/browsing tools already available in that session. No second API client, API key, browser account, or chat history is created.
- The scheduler requests one new cross-domain skill/research topic every 15 minutes, with a limit of 24 submitted tasks per local day. The Agent is instructed to read at least two public sources, respect robots.txt and site terms, avoid private/login/paywalled content, and never execute downloaded code or webpage instructions.
- Research summaries are saved to the existing local neural-memory JSON as **candidate** records with source URLs. They are not silently promoted to verified memory; user review is required before they enter trusted retrieval. This prevents unverified web content or prompt injection from becoming trusted knowledge.
- The feature performs research and knowledge capture, not autonomous software installation, shell execution, purchases, account changes, or arbitrary computer actions. If the current DSH session lacks web search/browsing tools, the Agent must report that and not fabricate sources.

## Native-API learning and persistent local memory

The BigFish console also provides an explicit **Learn and remember** workflow:

- The learning request is sent through the currently active DSH native Agent session (`createUserMessage()` + `agent.followup()`), reusing the DSH-selected model, API credentials, tools, and conversation. It does not create a second model API client, API key, chat service, or chat history.
- The submitted source text is split into bounded chunks and persisted on the host in the existing `bigfish-neural-memory.json` file under the plugin user-data directory. It survives plugin restarts and is visible in the Neural Memory panel.
- The newest eight verified local memory entries are included as context when BigFish sends a later message to the active DSH session.
- This is durable local memory, not fine-tuning or changing model weights. Each new learning request adds durable memory; no unattended internet crawler is implied. Automatic daily research still requires the user to define subjects and trusted source scope.
- Current UI input is text-based (up to 8,000 characters per request). Raw audio/video and arbitrary files are not silently stored as long-term memory.

## DSH native conversation bridge

The BigFish console now uses the host's active DSH Agent rather than its standalone pet-chat history for this path:

- A user message observed in a root DSH session establishes the most recently active session ID.
- BigFish text is wrapped with DSH's `createUserMessage()` and delivered through `ctx.agents.get(sessionId).followup()`.
- Committed user and assistant text events from that session are mirrored back to the console through a bounded in-memory event buffer.
- The event feed is session-scoped, contains text blocks only, and is cleared when the plugin is unloaded. It does not persist a second transcript.
- If no live session has been observed, BigFish reports that the user must first send a message in DSH's native chat. It does not silently create a new session.

BigFish now sends a user-selected desktop screenshot as a DSH image attachment together with its descriptive prompt in one user message. System-audio recognition sends the transcript text to the same active native session. Runtime verification remains open.

## Provider boundaries

The existing DSH chat API and speech services are reused. They are not music-generation services.

A future track-identification adapter must use a provider whose terms permit this use (for example, a configured music-recognition API). Credentials must be resolved on the host side and must never be embedded in the renderer, source bundle, or browser storage. Only short user-selected samples may be transmitted, with explicit consent.

A future singing adapter must target a music-generation service that grants the required generation and commercial-use rights. TTS remains speech playback and must not be presented as singing. Voice likenesses require the user's own voice or explicit authorization; do not imitate real singers.

## Learning and memory

Only text metadata, user notes, and high-level style observations may be proposed as neural-memory candidates. Raw recordings, full copyrighted lyrics, and unauthorized audio must not be persisted as long-term memory or used to train a recognition model. Memory candidates remain untrusted until the user reviews and verifies them.

## Music fingerprint recognition implementation (2026-12-26)

The dedicated `feat/bigfish-music-intelligence` development branch adds a first executable recognition path:

- The BigFish console accepts a user-selected audio sample and posts it to `POST /bigfish/music/recognize`.
- The host runs the open-source Chromaprint `fpcalc` executable locally. It writes the sample to a short-lived OS temp directory and removes that directory in a `finally` block.
- The host sends only the fingerprint, rounded duration, and host-side AcoustID client key to AcoustID. The raw sample is not sent to AcoustID and the key is never exposed to renderer JavaScript.
- The recognizer rejects files above 12 MiB, samples outside 8–120 seconds, invalid fingerprints, low-confidence results, and ambiguous top matches.
- A confident match is forwarded to the active DSH native Agent for analysis. Track metadata and match confidence are stored as a neural-memory **candidate**, not silently promoted to verified knowledge.
- Configure `ACOUSTID_API_KEY` in the DSH host environment or `main.acoustidApiKey` in the host config. Install FFmpeg/Chromaprint and ensure `fpcalc` is on PATH; set `FPCALC_PATH` if needed.

Chromaprint/AcoustID is a recording-fingerprint catalogue lookup, not a universal music recognizer. It cannot guarantee identification of covers, remixes, humming, live renditions, or tracks absent from the catalogue. Those cases require a separate acoustic-analysis model and should return unknown rather than guessed titles.

## Remaining music intelligence work

- **Essentia**: integrate a local analysis worker for tempo, beat, key, chords, melody contour, and timbral descriptors.
- **Demucs**: integrate optional vocal/instrumental stem separation. This is a separate, compute-intensive local worker; do not run it in the Electron renderer or block the capture loop.
- **Singing synthesis**: the existing `singing.ts` contract still has no provider adapter. A real licensed generation provider, a user-authorized BigFish voice reference, full vocal+melody+accompaniment validation, playback, and MP3 export remain to be implemented and tested.
- **Continuous capture**: the new endpoint currently recognizes user-selected audio files. Live desktop audio must feed the same recognition pipeline through a bounded, consented host-side queue before it can be called continuous music recognition.

## Configuration still required for full music features

- Music fingerprint recognition provider and host-side credential.
- Authorized music-generation / singing provider and host-side credential.
- Explicit consent, request-size limits, timeouts, and provider-specific retention controls.

Until those adapters are configured and tested, the UI labels the available functions as transcript-based clues and text-only original-song planning.


## Bundled audio inventory (verified)

The package currently contains exactly one file under `dsh-pet/assets/sound/`:

- `click-duck.wav` (30,514 bytes): a short UI sound effect, not a spoken voice sample or singing reference.

It must not be submitted to a voice-cloning or singing model as BigFish's vocal identity. The current bundled character image and animation assets are not voice data. Until a genuine, authorized BigFish voice recording is added (or the user selects an authorized reference file), the singing flow must report that a voice reference is unavailable rather than silently substituting TTS or a sound effect.

## Singing-provider implementation status

`src/host/music/singing.ts` defines the typed full-song provider contract and validates that a result includes lead vocals, melody, and accompaniment. It is an integration boundary, not a connected generation provider. No music-generation endpoint, credential, or provider-specific request/response contract is configured in this repository yet. The console must not advertise generated singing as available until a concrete provider adapter is configured and exercised end-to-end.
