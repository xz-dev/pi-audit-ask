# question-audit Specification

## Purpose

Prevent unnecessary interruptions while preserving the user's authority over consequential choices. Review every proposed question privately before notifying any human or opening any answer channel.

## Requirements

### Requirement: Review the batch before publishing it
For each valid, presentable Ask call, the plugin SHALL review the batch in a private fork of the current effective session, require one disposition per original question, and publish only the retained questions in original order. TUI, RPC and external answer channels SHALL agree on the displayed questions. Review judgments SHALL remain separate from human answers.

#### Scenario: A mixed batch is reduced
- **WHEN** one question is already answered and another needs a human decision
- **THEN** only the latter is published and answerable; its answer maps to its original question, while the first question's disposition and basis are returned to the calling agent, not recorded as a new user response.

#### Scenario: No question survives or the call is cancelled
- **WHEN** the audit drops every question, or the call is cancelled before publication
- **THEN** no questionnaire, prompt event or waiting-for-user signal is emitted; the caller can distinguish a completed audit with no questions from a cancelled call.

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

### Requirement: User-controlled policy and tools
Users SHALL be able to replace the default audit prompt and add tool names to a denylist. During investigation the reviewer SHALL be able to call the tools that Pi makes callable to the live parent Ask invocation, except Pi's native write/edit tools and user-denied tools. Calls SHALL pass through Pi's nested dispatch and permission hooks; model-only tools SHALL NOT be copied or executed. Command execution SHALL remain available by default when the host permits it. The private result function SHALL remain available independently of the investigation tool list. A custom prompt SHALL NOT change enforced limits or bypass the publication gate.

#### Scenario: Interactive tools and host authorization
- **WHEN** the review fork is created or tries to invoke Ask or a known tool whose purpose is collecting a human response
- **THEN** these tools are not exposed or dispatched, and no recursive audit starts. A user may deny additional tools by name.
- **WHEN** an otherwise permitted lookup triggers a parent Pi authorization hook
- **THEN** Pi may show its own confirmation and wait for the user; the reviewer neither answers on the user's behalf nor suppresses the hook. A denied lookup does not execute.

#### Scenario: Use custom guidance with a blacklist
- **WHEN** a user configures custom guidance and denies a particular lookup tool
- **THEN** the reviewer receives that guidance, cannot invoke the denied tool or native `write`/`edit`, and can still use available `bash` and other non-denied tools during investigation.

### Requirement: Bounded review and explicit result
The logical audit SHALL permit up to ten investigation loops, counting model rounds rather than individual tool calls. The reviewer MAY call the private result function earlier. After round ten, Ask SHALL explicitly request submission in the same child and expose only the private result function for up to five model rounds. A valid submission SHALL finish immediately. Invalid window rounds SHALL NOT start another child or consume a whole retry. Prose, missing dispositions and malformed results SHALL NOT authorize publication. Exhaustion SHALL use the existing retry policy without opening another window.

#### Scenario: Tenth loop completes without a verdict
- **WHEN** the reviewer uses all ten investigation rounds without submitting
- **THEN** round eleven instructs the same child to submit the structured review through the private result function alone
- **AND** a valid result in that round ends the audit; an ordinary tool call or text answer cannot continue the search or release a question.

#### Scenario: Fifth submission round ends without a verdict
- **WHEN** none of rounds eleven through fifteen contain a valid verdict
- **THEN** existing retry policy receives one failed attempt without restoring any investigation or window allowance.

### Requirement: Retry without exposing unaudited questions
Ask SHALL allow one initial review attempt plus at most two retries on review failure. Cancellation SHALL NOT trigger a retry. Failed attempts SHALL NOT emit prompts, reset spent investigation budget or publish late results.

#### Scenario: Review service recovers
- **WHEN** the initial request fails temporarily and a retry returns a valid verdict
- **THEN** the plugin uses only the accepted verdict and publishes the retained questions at most once.

#### Scenario: Service remains unavailable
- **WHEN** all three attempts fail
- **THEN** the caller receives an audit failure, no original question is displayed, and Ask does not start a fourth attempt.
