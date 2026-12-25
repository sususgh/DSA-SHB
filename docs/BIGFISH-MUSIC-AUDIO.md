# BigFish Music & Audio

## Current implementation

The BigFish 2.0 console now has a music workflow that reuses the existing desktop audio capture and configured DSH speech-recognition provider:

- The user explicitly selects a desktop audio source and starts a five-second capture.
- The captured audio is sent to the existing `POST /voice/hear` endpoint. The audio is processed in memory and is not written to neural memory.
- The recognized text is shown in the console. A grounded analysis prompt can be copied for the active DSH chat; the model must say when the text is insufficient to identify a track.
- A separate action copies an original-song brief for the active DSH model, requesting new lyrics, song structure, BPM, key, chord progression, and a melody sketch.
- Neither action claims to perform audio fingerprint matching or generate a sung audio file.

## Provider boundaries

The existing DSH chat API and speech services are reused. They are not music-generation services.

A future track-identification adapter must use a provider whose terms permit this use (for example, a configured music-recognition API). Credentials must be resolved on the host side and must never be embedded in the renderer, source bundle, or browser storage. Only short user-selected samples may be transmitted, with explicit consent.

A future singing adapter must target a music-generation service that grants the required generation and commercial-use rights. TTS remains speech playback and must not be presented as singing. Voice likenesses require the user's own voice or explicit authorization; do not imitate real singers.

## Learning and memory

Only text metadata, user notes, and high-level style observations may be proposed as neural-memory candidates. Raw recordings, full copyrighted lyrics, and unauthorized audio must not be persisted as long-term memory or used to train a recognition model. Memory candidates remain untrusted until the user reviews and verifies them.

## Configuration still required for full music features

- Music fingerprint recognition provider and host-side credential.
- Authorized music-generation / singing provider and host-side credential.
- Explicit consent, request-size limits, timeouts, and provider-specific retention controls.

Until those adapters are configured and tested, the UI labels the available functions as transcript-based clues and text-only original-song planning.
