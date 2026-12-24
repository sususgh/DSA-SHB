# SHB — BigFish DSH Plugin 🐟

SHB is an independently maintained desktop-pet plugin for DeepSeek Harness (DSH). It brings the BigFish companion to the browser and desktop, with animated interactions, AI-powered conversation, voice input and speech playback, and workflow-aware behavior.

- **Source repository:** https://github.com/sususgh/DSA-SHB
- **npm package:** `@sususgh/shb`
- **Current package version:** `0.4.20`
- **DSH plugin entry:** `lib/index.js`
- **Browser client entry:** `./client`

## Latest fixes (0.4.20)

- Fixed BigFish 2.0 control-panel mouse click-through so the panel remains interactive while open, including its close control.
- Added desktop-screen sources alongside application windows for explicit visual observation.
- Added coverage for desktop-screen observation source discovery.

## What SHB adds

### AI conversation and voice interaction

- Chat with the pet using the configured DSH model; each pet can have its own personality.
- Let the pet speak its conversation replies and manually triggered messages aloud.
- Use the microphone in the chat window to turn spoken input into text, ready to send.
- Choose a voice and volume, control automatic speech playback, and replay an individual reply.
- Keep speech playback coordinated between browser and desktop so the same pet does not speak from both ends at once.
- Bring your own speech synthesis or speech-recognition implementation through the extension interfaces.

### A responsive animated desktop companion

- Rich animation library for idle, movement, play, work, conversation, sleep, and other reactions.
- Multiple pets with independently configurable size, position, animation sets, and personality.
- Click, drag, throw, and collide with pets using configurable movement physics.
- Follow DSH session activity with status animations for thinking, working, waiting, success, and errors.
- Optional periodic messages, persistent chat history, image attachments, and reply illustrations.

### Useful everyday features

- Track supported provider balances and show matching pet reactions; custom providers can be added.
- Check local weather and approximate city context for conversation.
- Keep a to-do list with due dates and progressively timed reminders.
- Put the pet to sleep to pause ordinary activity and reminders, with configurable sleep poses and dream messages.
- Receive desktop notifications for task completion and actions that need attention.

### Flexible ways to run and extend it

- Run as a browser overlay in DSH Web, a transparent always-on-top desktop companion, or in standalone mode.
- Use on Windows, Linux, and macOS, subject to the documented platform and browser requirements.
- Integrate other extensions through the local HTTP API or the in-page Cordis service.
- Customize pet packs, animations, behavior, physics, models, and configuration.

See the repository's [README](https://github.com/sususgh/DSA-SHB#readme), [FEATURES.md](https://github.com/sususgh/DSA-SHB/blob/main/FEATURES.md), [CONFIG.md](https://github.com/sususgh/DSA-SHB/blob/main/CONFIG.md), and [API.md](https://github.com/sususgh/DSA-SHB/blob/main/API.md) for full details.

## Install

In the DSH plugin manager, search for or enter:

```text
@sususgh/shb
```

You can also install it from the command line using your DSH plugin manager workflow.

## Attribution and licensing

SHB is independently maintained by `sususgh` and is based on the open-source upstream project [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet). Original upstream attribution and applicable third-party asset and character licenses are retained. Code licensing and character/material usage rights are distinct; see the repository's [LICENSE](https://github.com/sususgh/DSA-SHB/blob/main/LICENSE) and [README](https://github.com/sususgh/DSA-SHB#许可) for the full notices.

This repository and npm package are maintained independently by `sususgh`; they are not the npm package maintained by `PC2005-cloud`.
