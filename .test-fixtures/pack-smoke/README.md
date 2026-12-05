# Verify the packaged Ask

From the checkout, run `npm ci && npm test`. To test the actual package instead of loading source files from the checkout:

```sh
PI_BIN=/absolute/path/to/pi bash .test-fixtures/pack-smoke/check.sh
```

The check packs with npm, installs the archive into a temporary consumer project, starts a loopback model fixture, and drives a real Pi session via RPC. `PI_BIN` must be usable with an isolated HOME. To check the existing notification bridge as well, set `ASK_SMOKE_BRIDGE` to the absolute path of `ask-user-semantic-hook.ts`.

Five scripted conversations cover one retained decision, an entirely resolved batch, denied parent authorization, an explicit result-only prompt after ten investigation rounds, and a `--no-session` parent with image blocking enabled. The ephemeral case also tries a denied tool from inside the permitted lookup and checks Pi's native dispatch returns the audit denial. The fixture checks parent context in the child's request, the evidence tool result, the child tool list, parent call ID and final answer indexes. With the bridge enabled it also checks the actual wait-start/wait-finish events (none for the entirely resolved batch). These deterministic tests check integration, not the judgment quality of any particular model.

## Verify terminal display and notification ordering

Run from the checkout with tmux and a Pi executable available:

```sh
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --status --preview
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --overlay --regular
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --reopen
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --editor-failure --history
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --partial
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --scrollback
PI_BIN=/absolute/path/to/pi node .test-fixtures/pack-smoke/terminal.mjs --early-answer
```

The fixture captures the raw PTY stream as well as the displayed pane. `--status` forces a real retry, `--partial` waits without notifying while only one of the question text or option row fits, `--scrollback` checks that a regular-screen write does not count if the question scrolls out of the committed viewport, and `--preview` verifies that preview clicks still scroll without submitting an answer. Set `ASK_SMOKE_NOTIFY=/absolute/path/to/pi-notify/index.ts` to run the migrated example through that consumer with two local delivery sinks. The fixture never loads your personal configuration or contacts live notification services.

`--reopen` uses deterministic review verdicts for two concurrent calls to verify the hidden overlay's reopening hint. `--editor-failure --history` checks that the card shows the error, the draft remains editable, and a reopened session shows only the answer.

`fake-provider.mjs` adapts the local SSE fixture from `xz-dev/pi-reflect-watchdog`; its license is included alongside it.
