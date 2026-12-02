## Why

After ARM64 validation passed, Ask interrupted a user to choose between running two Intel checks already required by the acceptance plan and leaving that plan unfinished. The reviewer kept the question because the previous run named only ARM64; it did not identify a new decision for the user.

## What Changes

- Have the default reviewer suppress a continuation question when the user's existing request covers the necessary next step and deferral would merely leave the task incomplete. Return the basis to the caller, not a user answer.
- Retain the question when proceeding would cross an unresolved boundary, such as a user-imposed checkpoint, first public disclosure, or an unapproved cost. Identify what the user would be deciding, not just why the work matters.
- Evaluate the same question under contrasting conversation histories so success requires distinguishing the user's intent, not matching words like “continue” or “pause”.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `question-audit`: Distinguish routine continuation of requested work from a decision that still belongs to the user.

## Impact

Affects the built-in decision guidance in `audit/policy.ts` and its reviewer-quality examples. No changes to custom policy replacement, disposition schema, publication channels, host permissions, or dependencies.
