## Context

See [proposal.md](proposal.md) for the motivation and [the delta spec](specs/ask-presentation/spec.md) for observable behavior. In `ask-user-question.ts`, live phases currently flow through one `ctx.ui.setStatus` slot and the overlay-reopen and external-editor messages use `ctx.ui.notify`. The conversation card already has custom call and result renderers in `view/transcript.ts`. Pi routes partial tool results to the existing card by tool call ID, marks them as partial for the renderer, and replaces the partial result when the call ends.

## Goals / Non-Goals

**Goals:** Use Pi's existing per-call rendering seam, keep live content out of recorded results, and keep the committed questionnaire frame as the boundary for the waiting phase.

**Non-Goals:** Add a Pi widget API, change questionnaire layout or key handling, add a new notification channel, or change RPC, external answering, private review, or any final tool result format.

## Decisions

1. **Use the existing partial tool-result path.** Publish the latest safe, localized state through the tool's update callback for terminal calls. Render it in a distinct partial branch before reading final receipt fields. Each update carries the current phase and any currently relevant notices; it is not a log. Keep the title neutral during live updates and do not send candidate questions, provider errors, or private review detail as progress. Leave final result content, receipt rendering, and legacy replay on the existing path. Compared with `setStatus`, `setWidget`, or standalone messages, this reuses the card Pi already owns and lets the host associate updates and final results with the right call without an Ask-wide status registry.
2. **Keep phase and notices separate within the call.** Publish a retry from the actual audit-attempt callback and waiting from the existing first-visible-frame callback, not from the mount or the early prompt event. Derive the reopen hint from whether the overlay is actually hidden and the configured shortcut; the inline collapsed row remains a control, not another notice channel. Report an editor failure in the card without intercepting the next keystroke or replacing the draft; keep the visible text concise and safe. Clear resolved notices and ignore late updates once the call settles. A missing or failed progress publisher must not interrupt the call or fall back to a banner. Skip live updates for explicit RPC calls.
3. **Keep terminal status signaling independent of the card.** Remove Ask's shared visible footer text and separate notices, not Pi's own progress indicator, the `blocked` integration, the display hook, or the bell. Replacing those signals with card render events would change their timing or clients. Keep the existing once-per-call display and settlement guards.

## Risks / Trade-offs

- A partial payload could accidentally enter the final receipt path and show a success marker or question header before review completes → render partial data explicitly and verify both live frames and session replay.
- A fast external answer, overlay remount, or late editor completion can race with the last update → close the per-call publisher on settlement and test final replacement and concurrent calls.
- The card can scroll out of the viewport while the user reads earlier messages, and an overlay can temporarily cover it → keep notices compact and put the reopening key first; do not add a second global surface. Verify the hint becomes visible when an overlay is hidden in the supported terminal layout.

## Migration Plan

No migration is required. Existing sessions render their recorded final receipts unchanged, and notification settings need no changes. Rolling back restores the previous visible status placement without changing receipt compatibility.
