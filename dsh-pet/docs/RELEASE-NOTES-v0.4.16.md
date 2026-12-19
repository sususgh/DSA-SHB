# dsh-pet 0.4.16 — BigFish release hardening

## Included

- BigFish desktop companion integration with opt-in screen observation, microphone, system audio, background learning, and input-control capabilities.
- Selected-window observation lifecycle and guarded IPC.
- Windows keyboard and mouse control with a short renewable lease, explicit allowlisted keys, foreground-window checks, and stop-on-focus-loss behavior.
- Local structured game-event learning and verified episodic-memory foundations.
- Documented learning-consent, game-learning, and neural-memory HTTP routes in OpenAPI 3.1.
- Installable plugin tarball included in the GitHub Release alongside Windows and Linux desktop packages.

## Release hardening

- Replaced runtime private class fields with declared TypeScript fields and constructor assignment to avoid undeclared OXC runtime helper imports.
- Corrected browser runtime DOM/media constructor references.
- Corrected route tests to assert HTTP status from the response envelope.
- Made voice queue timing tests resilient to asynchronous filesystem and scheduler load.

## Validation

- Full npm prepack gate passed: build, type-check, lint, import-cycle checks, runtime lint, formatting, package integrity, and OpenAPI validation.
- Full test suite: 3,061 passed, 0 failed, 1 skipped (3,062 total).
- BigFish Windows and Ubuntu runtime tests passed.
- BigFish neural-memory type checks and tests passed.
- Physical Windows 10 end-to-end testing remains outstanding; the Windows build is CI-validated, not hardware-certified.
