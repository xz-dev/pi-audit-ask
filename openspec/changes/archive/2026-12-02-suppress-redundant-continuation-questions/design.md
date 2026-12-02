## Context

The private reviewer already receives the conversation, question text and option descriptions. `audit/policy.ts` distinguishes evidence that resolves a question from a reversible detail the caller can decide. Its instruction to keep questions that materially affect a goal also fits almost any required step if the reviewer compares finishing with stopping. See `proposal.md` for the observed case.

## Goals / Non-Goals

**Goal:** Judge the decision left to the user, not the importance of the underlying work. Apply the same rule across languages and question phrasings.

**Non-goals:** Do not decide whether an operation is permitted, select a tool option on the user's behalf, or change what happens after an audit. Do not introduce a new disposition, permission store, or configuration option.

## Decisions

1. **Compare the next action with the limits already established.** In the default guidance, ask what proceeding would change for the user beyond carrying out the request. Read the descriptions as well as the labels: a “read-only job” may still require a first public push. Treat an agent's description of a single run as evidence about that run, not automatically a standing limit or blanket permission. Respect actual limits regardless of who phrased the option: for example, selecting an option that promises a stop before Intel creates a checkpoint.
2. **Use `resolved`, not `delegate` or an automatic “continue” answer.** The task supplies the reason to proceed in the routine case; the agent has not been delegated a fresh product decision. Give the caller that reasoning. When the question survives, name the new consequence or checkpoint in the existing basis and use `keep_with_explanation` only if the user needs additional background. Put this in the replaceable default policy, not in the host protocol: a hard filter on words like “continue” would hide legitimate approvals and override custom policies.
3. **Test the judgment with paired histories.** Reuse the manual production-reviewer quality fixture. Supply the same Chinese question and options about Intel in both runs. In A, both targets are required and the established temporary-branch method, visibility and cost stay the same. In B, change only the user's checkpoint. A must yield `resolved` citing the task as evidence; B must retain the question and cite the checkpoint. A third case covers a first public push. Judge the action and meaning of the basis, not exact prose. Do not include the later user correction or expected verdict in the reviewer's input.

## Risks / Trade-offs

- **Mistaking a required outcome for permission to use any method** → Keep the first-public-push case even if the checkpoint pair passes. Suppressing an Ask never bypasses host authorization.
- **Passing a prompt-text assertion while the model still asks** → Compare the old and revised guidance on the same cases and model. Record observed verdicts and bases; a provider error is not a verdict. Keep these live comparisons out of deterministic CI.
