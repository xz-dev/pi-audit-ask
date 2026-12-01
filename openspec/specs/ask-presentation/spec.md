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
The TUI SHALL distinguish active review, a retry that has actually started, preparing the questionnaire, and waiting for an answer. An active retry SHALL display the attempt number. Waiting SHALL begin only once a question is displayed and answerable. Progress SHALL NOT expose candidate questions, audit reasons, or audit tool traffic. The TUI SHALL clear active status when a call ends and SHALL distinguish no questions needed, cancellation before display, audit failure, UI failure, and closing an already displayed questionnaire without an answer. Answer receipts SHALL continue to show only the relevant presented questions and user answers.

#### Scenario: A slow review retries, then succeeds
- **WHEN** the initial audit is pending, a second attempt starts, and the accepted verdict produces a questionnaire that takes time to load
- **THEN** the user can distinguish review, retry attempt 2, and preparing the questionnaire; only the first answerable frame changes the status to waiting, and the active status clears on completion.

#### Scenario: No user answer was collected for different reasons
- **WHEN** the audit retains nothing, the call is cancelled before display, audit or display fails, or the user closes a displayed questionnaire without answering
- **THEN** the terminal record identifies the corresponding outcome without presenting an unshown question or implying the user declined a question they never saw.

#### Scenario: One of two concurrent Ask calls finishes
- **WHEN** one call ends while another is still reviewing or waiting for an answer
- **THEN** the completed call does not clear or mislabel the still-active call's status.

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
