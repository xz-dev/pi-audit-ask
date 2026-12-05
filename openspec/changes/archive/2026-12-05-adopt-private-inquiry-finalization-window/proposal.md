## Why

Ask currently lets its last investigation round end without explicitly telling the reviewer to submit. Use the shared result-only window without weakening Ask's publication gate.

## What Changes

- Adopt `pi-extension-utils` finalization after the existing ten investigation rounds.
- Keep the same memory child, allow five result-only rounds, and update the dependency pin and lockfile.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `question-audit`: prompt the existing reviewer and allow bounded structured submission after investigation.

## Impact

`audit/index.ts`, audit tests and package metadata. Implements the Ask slice of `pi-extension-utils` change `add-private-inquiry-finalization-window`.
