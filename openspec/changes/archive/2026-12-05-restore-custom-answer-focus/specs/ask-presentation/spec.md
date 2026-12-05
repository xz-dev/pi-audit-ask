## ADDED Requirements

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
