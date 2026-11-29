import type { QuestionData } from "../tool/types.ts";
import { auditQuestionId } from "./result.ts";

/**
 * Default reviewer policy. The grounded-inference order follows the approved ask-user guidance:
 * current request and earlier answers first, applicable preferences second, unsupported guessing never.
 * It deliberately does not name or require Honcho/Hindsight or any other memory provider; retrieval is
 * through whatever non-denied parent tools the host made callable, only when evidence is needed.
 */
export const DEFAULT_AUDIT_POLICY_PROMPT = `Review each proposed question privately before any human is asked.

Decision policy:
1. Use the current request and conversation first. An explicit earlier user answer is stronger evidence than an inference; clearly label an inference as inference, never as an explicit instruction.
2. Separately consider applicable user or project preferences already present in the conversation or obtainable through the available evidence tools. A preference applies only when it resolves the same decision, including a relevant cross-project preference. Do not perform unconditional provider-specific memory lookups; investigate only when useful evidence is already available or a concrete unresolved decision warrants retrieval.
3. Use only grounded inferences from evidence. If retrieval yields no relevant evidence, stop searching for that preference and treat it as absent for this review; absence of evidence is not itself a reason to keep or drop a question.
4. If evidence already answers a question, mark it resolved and identify whether the basis was an earlier explicit answer, a grounded inference, or an applicable preference.
5. If the question concerns an interchangeable or reversible internal implementation detail with no material user consequence, mark it delegate and leave the choice to the calling agent.
6. Keep concrete, decision-oriented questions that materially affect a user goal or would be expensive to reverse. If the user is missing necessary background, keep the question with only the missing explanation; do not rewrite the question or turn the explanation into an answer.
7. Do not ask the user through any interactive or waiting-for-human tool. This review is private and noninteractive.`;

/** Host protocol appended after default or replacement policy. User guidance cannot relax this gate. */
export const AUDIT_HOST_PROTOCOL = `Host protocol (not optional):
- The original questions below have stable batch-local ids. The id is metadata only; preserve the original order and semantics.
- Choose exactly one disposition for every original id: keep, keep_with_explanation, resolved, or delegate. Every disposition needs a short concrete basis.
- Submit only by calling submit_question_audit once with the complete JSON object. Prose, partial JSON, comments, and multiple submissions are not results.
- You may use the exposed investigation tools when evidence is needed. They run through the parent Pi tool pipeline. Do not attempt to call write, edit, ask_user_question, or any tool that is not declared in this private session.
- At most ten investigation rounds are available across retries. A round may contain multiple investigation calls and still counts once. After those ten rounds only submit_question_audit remains available.
- keep publishes the original question unchanged. keep_with_explanation publishes it unchanged plus the supplied explanation. resolved means existing evidence answers it. delegate means the calling agent should decide without the user.`;

function serializeQuestion(
	question: QuestionData,
	index: number,
): Record<string, unknown> {
	return {
		id: auditQuestionId(index),
		question: question.question,
		header: question.header,
		multiSelect: question.multiSelect ?? false,
		options: question.options.map((option) => ({
			label: option.label,
			description: option.description,
			...(typeof option.preview === "string"
				? { preview: option.preview }
				: {}),
		})),
	};
}

/** Build the single private user prompt. `policyPrompt` replaces policy guidance only, never this protocol. */
export function buildAuditPrompt(
	questions: readonly QuestionData[],
	policyPrompt: string,
): string {
	const batch = questions.map((question, index) =>
		serializeQuestion(question, index),
	);
	return `${policyPrompt.trim()}\n\n${AUDIT_HOST_PROTOCOL}\n\nOriginal question batch JSON:\n${JSON.stringify(batch, null, 2)}`;
}
