## Context

`audit/index.ts` currently drives `streamSimple`, `submit_question_audit` and nested tool dispatch; `audit/fork.ts` captures active ancestry and creates native in-memory children. `ask-user-question.ts` publishes and opens answer channels only after an accepted review. See the [shared contract](https://github.com/xz-dev/pi-extension-utils/blob/main/openspec/changes/archive/2026-12-02-share-private-inquiry-feedback/design.md) and the existing [`question-audit` contract](../../fork-and-audit-ask/specs/question-audit/spec.md).

## Goals / Non-Goals

**Goals:** Remove Ask's independent retry control and free-form diagnostic wiring while preserving its result transport, tools, budgets, and audited publication gate.

**Non-goals:** Adopt the file protocol, make Ask's audit tool public, alter review policy, make more model requests, log an audit on disk, or change which questionnaire frames trigger notification.

## Decisions

1. Adapt the current in-memory fork to the shared attempt driver. Capture the source once; keep the ten investigation rounds across fresh children, a submit-only final round once exhausted, at most three attempt opens, and current `maxRetries: 0`. On invalid output, compose safe rule/field feedback into the next allowed child prompt, not an extra request in the current child. Provider/setup failures do not become format feedback.
2. Keep native nested dispatch, the current permissions and denylist, and batch admission under Ask. The adapter accepts only one valid `submit_question_audit` per current review and cannot directly open answer channels. Preserve the typed `audit_failed` outcome and give the calling model a safe useful summary rather than forwarding raw provider content, tool data, or private details.
3. Project attempt-start and settlement into the existing localized per-call status. Keep questionnaire preparation, answerable display and waiting phases downstream and separate. The existing first-answerable-frame notification, RPC/external answers, order/mapping, cancellation, and concurrent call status remain local and independent.

## Risks / Trade-offs

- **Budget counts rounds, not admitted calls** → Exercise multiple helpers in one round, a retry after partial spend, and a submit-only round after exhaustion; do not reuse the file profile's call budget.
- **Permission or publication regression** → Verify nested authorization hooks still run, recursive and denied tools do not run, and no unaudited candidate is published on rejection, exhaustion, or cancellation.

## Migration Plan

The same implementation session applies Ask after the file consumers and pins their validated artifact. `fork-and-audit-ask` is a compatibility input, not another change to implement or archive as part of this apply. Keep the existing notification contracts and roll back this adapter and pin independently if needed.
