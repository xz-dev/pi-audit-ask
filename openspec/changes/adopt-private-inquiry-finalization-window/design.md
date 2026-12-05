## Context

Ask owns an in-memory, round-driven audit. The shared file adapter cannot enforce its tool list.

## Goals / Non-Goals

Use the shared operation-wide window; retain the original validation and publication gate. No disk transport or new investigation budget.

## Decisions

Open the window at the tenth-round boundary. Append host guidance to the same child, expose only `submit_question_audit`, and append safe feedback between invalid window rounds. Report the final invalid response to the existing retry policy once the window expires.

## Risks / Trade-offs

A replacement must not reset investigation or finalization accounting. Assert counts and child identity using the real audit entry.
