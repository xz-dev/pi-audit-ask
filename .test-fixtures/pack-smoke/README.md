# Verify the packaged Ask

From the checkout, run `npm ci && npm test`. To test the actual package instead of loading source files from the checkout:

```sh
PI_BIN=/absolute/path/to/pi bash .test-fixtures/pack-smoke/check.sh
```

The check packs with npm, installs the archive into a temporary consumer project, starts a loopback model fixture, and drives a real Pi session via RPC. `PI_BIN` must be usable with an isolated HOME. To check the existing notification bridge as well, set `ASK_SMOKE_BRIDGE` to the absolute path of `ask-user-semantic-hook.ts`.

Four scripted conversations cover one retained decision, an entirely resolved batch, denied parent authorization, and a `--no-session` parent with image blocking enabled. The ephemeral case also tries a denied tool from inside the permitted lookup and checks Pi's native dispatch returns the audit denial. The fixture checks parent context in the child's request, the evidence tool result, the child tool list, parent call ID and final answer indexes. With the bridge enabled it also checks the actual wait-start/wait-finish events (none for the entirely resolved batch). These deterministic tests check integration, not the judgment quality of any particular model.

`fake-provider.mjs` adapts the local SSE fixture from `xz-dev/pi-reflect-watchdog`; its license is included alongside it.
