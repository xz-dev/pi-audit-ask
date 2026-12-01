## ADDED Requirements

### Requirement: Shared private review retry remains distinct from showing questions
Ask SHALL derive review status and safe terminal failure from its current tool call's private review operation. An actual fresh-child retry SHALL show its attempt number; a rejected but normally completed submission SHALL receive a specific safe correction in the next already-authorized child's prompt. The existing in-memory submission, permissions, investigation-round budget and three-attempt limit SHALL remain unchanged. Setup and provider failures SHALL NOT be presented to the reviewer as invalid-submission corrections. Exhaustion SHALL return a safe `audit_failed` outcome without raw provider/tool data, an audit transcript or a fabricated disk locator. No review failure, cancellation or progress update SHALL present an unaudited question or produce a display event.

#### Scenario: Invalid submission followed by a successful retry
- **WHEN** the first child omits a required disposition and the next authorized child submits a valid verdict
- **THEN** the second child's prompt identifies the missing disposition safely, its status shows the actual second attempt, and only approved questions may enter preparation and display.

#### Scenario: Review fails while another Ask call is active
- **WHEN** the current audit exhausts its attempts while another Ask call is reviewing or answering
- **THEN** the failed call publishes no questionnaire or display notification, returns its own safe failure and clears only its own review state.
