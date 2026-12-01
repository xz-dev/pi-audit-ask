## 1. Adopt the in-memory review adapter

- [x] 1.1 Pin the validated shared artifact and verify the Ask path does not load a file-mode runner or require standalone watchdog installation.
- [x] 1.2 Replace the local retry loop with shared attempt transitions around the existing in-memory child and native nested tools. Verify fresh child identity, safe invalid-submission feedback in the next authorized prompt, three total attempts, ten investigation rounds across attempts, submit-only exhaustion, permission hooks, and no disk evidence or disabled-tool effects.
- [x] 1.3 Map shared progress and failure into localized per-call status and safe `audit_failed` output. Verify provider errors do not become format re-asks, no raw errors or locators leak, and a finished call cannot clear another active call.

## 2. Verify Ask publication

- [x] 2.1 Run Ask's check suite and exercise no candidate publication after rejection/cancellation/exhaustion; retained order and answer mapping; and TUI first-answerable-frame notification versus RPC/external early answer. Report the result to the current session's joint verification.

Verification: 976 tests passed, including fresh-child schema correction, the shared investigation-round allowance, provider redaction, per-call status cleanup, and answer publication/mapping. In stock Pi co-install, three invalid submissions gave `audit_failed` without opening a questionnaire or emitting the display event.
