# ChatGPT Computer Control Bridge

This feature adds an explicit local consent gate for ChatGPT-operated Windows desktop actions.

## User experience

- The bridge may start with Windows, but its control gate always starts **OFF**.
- The user must turn on **完全控制** inside the local DSH/BigFish control panel.
- Once enabled, the active authenticated session receives screen, pointer, keyboard, window, file, process, and terminal capabilities.
- Turning the switch OFF, stopping the host, or losing the authenticated connection revokes the session.
- High-risk actions (for example deleting important files, administrator operations, installing software, or publishing a release) require a separate confirmation.

## Security boundary

The local UI is the only authority allowed to enable the gate. A ChatGPT request can use an already-enabled session but cannot enable it, extend it, or bypass a confirmation. Every OS action must call the gate immediately before execution and bind the request to the active session and device.

## Implementation status

The consent gate and unit tests are the first implementation slice. This is not yet a complete remote-control product: authenticated transport, the local Windows service, screen/input/file/process adapters, control-panel switch wiring, packaging, and end-to-end Windows verification remain to be implemented.
