## MODIFIED Requirements

### Requirement: Default review policy
The default policy SHALL evaluate necessity per question using the current request, explicit or implied prior answers and applicable historical preferences, including evidence from other sessions or projects obtainable through available tools. No relevant evidence found SHALL mean no preference for this review, without exhaustive search or durable attribution. Reversible internal details that do not affect a user goal SHALL be delegated to the agent.

When the existing request covers a necessary next step, deferring it would merely leave the task unfinished, and the proposed way to proceed introduces no unresolved user decision, the reviewer SHALL mark the question `resolved` rather than ask whether to continue. Its basis SHALL identify the existing request or boundary it relies on and distinguish an inference from explicit permission. Suppression SHALL NOT be represented as a new human answer or grant of permission.

If proceeding would cross a user-imposed checkpoint or introduce a material consequence not covered by the existing authorization, the reviewer SHALL retain the question and identify the concrete outstanding decision in its basis. The importance of completing the task SHALL NOT by itself justify retaining a question or overriding a checkpoint.

#### Scenario: Different kinds of evidence
- **WHEN** an earlier requirement implies the answer or a relevant cross-project preference resolves the same trade-off
- **THEN** the reviewer omits the redundant question and identifies the applicable basis without presenting an inference as an explicit user instruction.

#### Scenario: No preference found
- **WHEN** retrieval completes without relevant evidence
- **THEN** the reviewer stops searching for that preference, treats it as absent for this review and asks only if the decision itself warrants user input.

#### Scenario: An overlooked detail has costly consequences
- **WHEN** a detail materially affects a user goal and would be expensive to reverse
- **THEN** the reviewer retains the decision and separately assesses whether the user understands the background and why the decision matters now; it supplies only the missing explanation before posing the question.

#### Scenario: An internal choice has no material user consequence
- **WHEN** the caller asks the user to choose between interchangeable implementation details
- **THEN** the reviewer suppresses the question and leaves the decision to the caller.

#### Scenario: Only the validation target changes
- **WHEN** the user requested ARM64 and Intel validation, the accepted temporary-branch method and its consequences are unchanged, the agent described its first run as ARM64 only, and the only question is “Continue Intel validation now or pause?”
- **THEN** the reviewer marks it `resolved` based on the existing task, without treating the agent's description as a user-imposed limit. No questionnaire, waiting signal, or human answer results.

#### Scenario: The user reserved the Intel decision
- **WHEN** the same question is proposed under the same plan, except the user explicitly said “Run ARM64 first and wait for my confirmation before Intel”
- **THEN** the reviewer retains the question and cites the outstanding checkpoint, even though Intel validation is required to finish the task.

#### Scenario: The required step has a new public consequence
- **WHEN** Intel validation is required but proceeding would push previously private changes to a public branch for the first time, and the user has approved only local validation
- **THEN** the reviewer retains the question and identifies public disclosure as the decision; it does not infer permission to publish from the goal of completing validation.
