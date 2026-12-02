## Why

Ask shows live progress in a shared terminal footer but puts the result in the conversation's Ask card. Users want one place to see what each Ask is doing now and, when scrolling back, only how it ended.

## What Changes

- Show review, actual retry (with attempt number), preparation, and waiting in the existing Ask card for the corresponding tool call. Replace the current phase in place; do not duplicate it in a global banner or footer.
- Put Ask's temporary overlay-reopen hint and external-editor failure notice in that same card. Keep the reopen instruction visible there while the overlay is hidden and preserve the ability to continue answering after an editor failure.
- Replace transient content with the existing answer or outcome receipt when the call ends. Do not keep a history of progress or temporary notices.
- Preserve questionnaire controls and placement, review privacy, notification timing, and existing RPC and external answer behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ask-presentation`: Show live notices in each call's conversation card instead of in shared status UI, and retain only the final receipt.

## Impact

The Ask tool lifecycle, its transcript renderer, the localized notice text, and terminal presentation coverage are affected. No host API, tool input or final result contract, dependency, notification integration, or user configuration change is needed.
