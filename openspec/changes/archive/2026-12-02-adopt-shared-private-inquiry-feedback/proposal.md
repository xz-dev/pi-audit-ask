## Why

Ask uses an independent in-memory retry loop for review. It can share private inquiry feedback and attempt orchestration without adopting a file result, exposing review traffic, or interrupting the questionnaire flow.

## What Changes

- Move bounded attempt orchestration onto the shared library through its explicit in-memory submission adapter. On an invalid structured submission, compose targeted feedback into the next already-authorized child attempt.
- Use scoped shared attempt and failure information in Ask's existing tool-call status. Keep a safe caller failure result and no file evidence; do not create an audit transcript on disk.
- Preserve native nested permissions and denials, the ten investigation-round allowance across up to three attempts, `submit_question_audit`, and the audited/questionnaire publication and notification gates.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ask-presentation`: Clarify audit phase/attempt and final failure without exposing private details or opening an unaudited question.

## Impact

`audit/index.ts`, `audit/fork.ts`, `audit/policy.ts`, `ask-user-question.ts`, status/localization, dependency metadata, and tests. The existing `fork-and-audit-ask` change owns the underlying audited-question contract; preserve its behavior rather than replacing or archiving it here. Depends on [`pi-extension-utils:share-private-inquiry-feedback`](https://github.com/xz-dev/pi-extension-utils/blob/main/openspec/changes/archive/2026-12-02-share-private-inquiry-feedback/proposal.md), which owns the coordinated rollout.
