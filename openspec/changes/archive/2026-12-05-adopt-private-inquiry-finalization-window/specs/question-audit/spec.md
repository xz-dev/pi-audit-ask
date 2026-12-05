## MODIFIED Requirements

### Requirement: Bounded review and explicit result
The logical audit SHALL permit up to ten investigation loops, counting model rounds rather than individual tool calls. The reviewer MAY call the private result function earlier. After round ten, Ask SHALL explicitly request submission in the same child and expose only the private result function for up to five model rounds. A valid submission SHALL finish immediately. Invalid window rounds SHALL NOT start another child or consume a whole retry. Prose, missing dispositions and malformed results SHALL NOT authorize publication. Exhaustion SHALL use the existing retry policy without opening another window.

#### Scenario: Tenth loop completes without a verdict
- **WHEN** the reviewer uses all ten investigation rounds without submitting
- **THEN** round eleven instructs the same child to submit the structured review through the private result function alone
- **AND** a valid result in that round ends the audit; an ordinary tool call or text answer cannot continue the search or release a question.

#### Scenario: Fifth submission round ends without a verdict
- **WHEN** none of rounds eleven through fifteen contain a valid verdict
- **THEN** existing retry policy receives one failed attempt without restoring any investigation or window allowance.
