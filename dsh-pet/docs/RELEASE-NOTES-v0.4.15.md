# dsh-pet 0.4.15

## BigFish desktop companion integration

This release brings the BigFish desktop companion foundation into the default branch and prepares it for DSH distribution.

### Included

- Session-scoped capability controls for screen observation, microphone, system audio, background learning, and input control. Sensitive capabilities remain off until explicitly enabled.
- Selected-window observation lifecycle and guarded IPC.
- Verified episodic-memory foundations with candidate/verified/rejected states and persistence checks.
- Consent-leased structured game-event learning foundations.
- Windows keyboard and mouse control with a short renewable lease, explicit allowlisted keys, foreground-window checks, and stop-on-focus-loss behavior.
- Visible BigFish control surface and emergency stop.

### Release boundary

This is the first public integration of the BigFish desktop-control foundation. It is not a claim of fully autonomous gameplay or continuous model-driven perception. Continuous vision/audio classification, automatic learning from model observations, some comment-scanner UI/platform adapters, and Windows 10 end-to-end acceptance testing remain follow-up work. Use the capability switches deliberately and keep input control supervised.

### Validation

The BigFish desktop runtime tests passed on Windows and Ubuntu GitHub Actions runners. Neural-memory type checks and tests passed on Ubuntu. Physical Windows 10 end-to-end validation remains outstanding.
