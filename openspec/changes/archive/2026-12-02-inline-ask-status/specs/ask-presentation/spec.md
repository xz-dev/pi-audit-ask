## MODIFIED Requirements

### Requirement: Explain Ask progress and outcomes in the TUI
Each active Ask call SHALL show its current phase in its own Ask card in the terminal conversation list, without duplicating it in a shared banner, footer, editor-adjacent widget, or separate conversation entry. The card SHALL distinguish active review, a retry that has actually started, preparation, and waiting for an answer. An active retry SHALL display the attempt number. Waiting SHALL begin only once the final questionnaire has been displayed and is answerable. Live content SHALL NOT expose candidate questions, private audit reasons, or audit tool traffic.

Ask SHALL show temporary notices for a hidden questionnaire overlay and for an external editor failure in that same card, without displacing the current phase. The card SHALL show the configured reopening shortcut while the overlay is hidden. An external editor failure SHALL leave the questionnaire answerable without losing the current draft.

When a call ends, its card SHALL replace its live content with only the final receipt. Earlier phases and temporary notices SHALL NOT remain as separate transcript entries or appear when the conversation is revisited or reloaded. Receipts SHALL distinguish no questions needed, cancellation before display, audit failure, UI failure, and closing an already displayed questionnaire without an answer. Answer receipts SHALL continue to show only the relevant presented questions and user answers. A call's progress, notices, and completion SHALL NOT change another call's card.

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
