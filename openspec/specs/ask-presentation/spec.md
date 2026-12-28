# ask-presentation Specification

## Purpose

Show users whether Ask is working or waiting for them, and send question notifications only when the final terminal questionnaire is visible and can be answered.

## Requirements

### Requirement: Notify only after a final questionnaire is displayed
Ask SHALL publish one notification trigger per tool call after the first terminal frame containing the final, answerable questionnaire has been written, provided that the call is still awaiting an answer. Completing the audit, publishing a prompt to an external listener, constructing a component, and requesting a render SHALL NOT by themselves trigger notification. Ask's built-in terminal bell SHALL obey the same display boundary and SHALL ring at most once per call.

#### Scenario: Audit changes a batch before display
- **WHEN** the audit drops one question and adds user-facing context to another, and the remaining questionnaire first becomes visible and answerable in the terminal
- **THEN** Ask emits one notification trigger after that frame; the notification contains only the final questionnaire's question text in displayed order, including any added user-facing context, and excludes dropped questions, options, previews, answers, and private audit reasons. If a notification limit requires shortening a question, the shortening is marked and does not replace its text with other content.

#### Scenario: A call ends without a visible terminal questionnaire
- **WHEN** no question survives, audit fails, the call is cancelled before display, another client answers it before display, or the TUI cannot display the questionnaire
- **THEN** Ask emits neither the notification trigger nor its terminal bell for that call.

#### Scenario: The same questionnaire is redrawn or moved
- **WHEN** a questionnaire is resized, refreshed, collapsed and reopened, or an inline attempt yields to an overlay
- **THEN** only the first visible answerable presentation can trigger notification; no later frame triggers it again.

#### Scenario: A host only confirms an RPC dialog request
- **WHEN** the questionnaire is handled by RPC, including fallback, and Ask has no confirmation that the client rendered it
- **THEN** its normal answering flow is preserved, but Ask does not treat the request as a terminal display or trigger this notification.

### Requirement: Explain Ask progress and outcomes in the TUI
Each active Ask call SHALL show its current phase in its own Ask card in the terminal conversation list, without duplicating it in a shared banner, footer, editor-adjacent widget, or separate conversation entry. The card SHALL distinguish active review, a retry that has actually started, preparation, and waiting for an answer. An active retry SHALL display the attempt number. Waiting SHALL begin only once the final questionnaire has been displayed and is answerable. Live content SHALL NOT expose candidate questions, private audit reasons, or audit tool traffic.

During each review round, the card SHALL show the current attempt and limit, the stage and its round number and limit, the current action, and elapsed seconds for that action. The card SHALL refresh once per second and reset elapsed time when the action or round changes. This timer SHALL stop on cancellation or review completion. Evidence checks SHALL NOT advance the investigation round or identify individual tools.

Ask SHALL show temporary notices for a hidden questionnaire overlay and for an external editor failure in that same card, without displacing the current phase. The card SHALL show the configured reopening shortcut while the overlay is hidden. An external editor failure SHALL leave the questionnaire answerable without losing the current draft.

When a call ends, its card SHALL replace its live content with only the final receipt. Earlier phases and temporary notices SHALL NOT remain as separate transcript entries or appear when the conversation is revisited or reloaded. Receipts SHALL distinguish no questions needed, cancellation before display, audit failure, UI failure, and closing an already displayed questionnaire without an answer. Answer receipts SHALL continue to show only the relevant presented questions and user answers. A call's progress, notices, and completion SHALL NOT change another call's card.

#### Scenario: Review changes action within a round
- **WHEN** the model has taken five seconds to respond in investigation round four on attempt two, then evidence checks start
- **THEN** the card changes from `Attempt 2/3 · Investigation 4/10 · Waiting for model reply · 5s` to `Attempt 2/3 · Investigation 4/10 · Checking evidence · 0s`.

#### Scenario: Investigation ends without a verdict
- **WHEN** the reviewer consumes the ten investigation rounds shared across attempts and enters the submission window
- **THEN** the card shows `Submission 1/5` through at most `Submission 5/5` on the same attempt. If a new attempt starts with no investigation rounds left, it shows `Submission 1/1` instead of restarting either budget.

#### Scenario: A slow review retries, then succeeds
- **WHEN** the initial audit is pending, a second attempt starts, and the accepted verdict produces a questionnaire that takes time to load
- **THEN** that call's card replaces review with retry attempt 2, followed by preparation; only the first answerable terminal frame changes the phase to waiting, and no phase appears in a global banner or footer.

#### Scenario: The user hides and reopens a questionnaire overlay
- **WHEN** a displayed overlay is hidden with the configured shortcut
- **THEN** the card shows that shortcut as the way to reopen it while preserving the waiting phase, and removes the hint when the overlay is reopened. No separate notice is added to the conversation.

#### Scenario: The external editor cannot open
- **WHEN** launching the external editor fails while the user is drafting an answer
- **THEN** the same card shows the failure without replacing the waiting phase or adding a separate notice, and the user can still edit and submit the existing draft in the questionnaire.

#### Scenario: A completed Ask is revisited
- **WHEN** an Ask call that previously showed live phases or temporary notices finishes, and the user scrolls back to it or reloads the conversation
- **THEN** the same card shows its final receipt, not its earlier phases or temporary notices.

#### Scenario: No user answer was collected for different reasons
- **WHEN** the audit retains nothing, the call is cancelled before display, audit or display fails, or the user closes a displayed questionnaire without answering
- **THEN** the card shows only the corresponding final outcome without presenting an unshown question or implying the user declined a question they never saw.

#### Scenario: One of two concurrent Ask calls finishes
- **WHEN** one call ends while another is still reviewing or waiting for an answer
- **THEN** only the finished call's card becomes a receipt; the still-active call keeps its own phase and any temporary notice.

### Requirement: Preserve audit and existing answer channels
The display notification SHALL be distinct from existing Ask prompt and answer events, and SHALL NOT require a notification consumer for Ask to finish. Existing audit policy, retry budget, dispositions, and caller-visible meaning of an empty audited batch SHALL remain unchanged. The supported pi-notify setup SHALL replace its tool-start trigger for Ask rather than enabling both triggers.

#### Scenario: An existing listener answers immediately
- **WHEN** an existing external listener answers an audited question as soon as it receives the prompt event, before any terminal frame shows the questionnaire
- **THEN** the answer still reaches the caller using the existing index mapping and the call emits no display notification.

#### Scenario: A supported notification configuration is migrated
- **WHEN** the documented pi-notify setup is switched from the tool-start trigger to the new display trigger
- **THEN** it uses only final question text as input, does not read the original tool arguments, and does not add a duplicate terminal bell.

### Requirement: Shared private review retry remains distinct from showing questions
Ask SHALL derive review status and safe terminal failure from its current tool call's private review operation. An actual fresh-child retry SHALL show its attempt number; a rejected but normally completed submission SHALL receive a specific safe correction in the next already-authorized child's prompt. The existing in-memory submission, permissions, investigation-round budget and three-attempt limit SHALL remain unchanged. Setup and provider failures SHALL NOT be presented to the reviewer as invalid-submission corrections. Exhaustion SHALL return a safe `audit_failed` outcome without raw provider/tool data, an audit transcript or a fabricated disk locator. No review failure, cancellation or progress update SHALL present an unaudited question or produce a display event.

#### Scenario: Invalid submission followed by a successful retry
- **WHEN** the first child omits a required disposition and the next authorized child submits a valid verdict
- **THEN** the second child's prompt identifies the missing disposition safely, its status shows the actual second attempt, and only approved questions may enter preparation and display.

#### Scenario: Review fails while another Ask call is active
- **WHEN** the current audit exhausts its attempts while another Ask call is reviewing or answering
- **THEN** the failed call publishes no questionnaire or display notification, returns its own safe failure and clears only its own review state.

### Requirement: Restore editable focus to a confirmed custom answer
When the user returns to a single-select question with a confirmed custom answer in the same open terminal questionnaire, Ask SHALL focus the “Type something.” row in editing mode. Ask SHALL show any retained draft for that question, or the confirmed text if there is no draft. Returning to the question SHALL NOT change the confirmed answer. While editing a previously confirmed custom answer, Tab and Shift+Tab SHALL switch tabs without confirming any changes, and Ask SHALL keep the editor text as a draft. Left and Right SHALL continue to move the text cursor while editing. The existing navigation behavior for first visits, questions with only a draft, questions with a confirmed predefined answer, multi-select questions, and the Submit tab SHALL remain unchanged.

#### Scenario: Enter keeps an unchanged custom answer
- **WHEN** the user confirms “Use the staging profile” as a custom answer, moves to another tab, returns without a pending draft, and presses Enter without editing
- **THEN** the custom answer row is focused and shows “Use the staging profile” on return; Enter keeps that answer and advances as usual instead of choosing the first predefined option.

#### Scenario: The user intentionally changes their custom answer
- **WHEN** the user returns to the question, edits the restored text to a different non-blank value, and presses Enter
- **THEN** Ask records the edited text as the custom answer and advances as usual.

#### Scenario: Tab and Shift+Tab leave edits unconfirmed
- **WHEN** the user returns to a confirmed custom answer, edits the text, and switches to another tab with Tab or Shift+Tab without pressing Enter
- **THEN** the tab switches, the last confirmed answer is unchanged, and returning shows the unconfirmed text.

#### Scenario: A newer draft is retained without replacing the confirmed answer
- **WHEN** the user returns to a question that has both a confirmed custom answer and a retained draft
- **THEN** the editor shows the draft, even if it is empty, and the confirmed answer remains unchanged on return.

#### Scenario: A predefined answer keeps its original focus behavior
- **WHEN** the user confirms a predefined option other than the first one and then returns to the question
- **THEN** the previously confirmed option has focus, and the custom answer editor is not active.
