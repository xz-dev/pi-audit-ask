## Why

Returning to a single-select question answered through “Type something.” puts the cursor on the first predefined option. Pressing Enter to keep the previous answer instead replaces the typed text and advances to the next tab.

## What Changes

- When the user returns to a single-select question with a confirmed custom answer, focus “Type something.” in edit mode and prefill its text using the existing draft rules.
- With no pending draft, Enter without edits keeps the previous answer and follows the existing advance behavior. The user can still edit the text or move to a predefined option and explicitly confirm it.
- While editing a previously confirmed custom answer, Tab and Shift+Tab still switch questions. Unconfirmed changes remain drafts.
- Leave first visits, draft-only tabs, predefined answers, multi-select answers, and the Submit tab unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ask-presentation`: Restore editable focus to a confirmed custom answer on return so Enter does not replace it with the first predefined option.

## Impact

- The terminal questionnaire's tab-transition logic and keyboard regression tests.
- No changes to audit, non-TUI answer paths, answer payloads, settings, or dependencies.
