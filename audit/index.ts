import {
	type ExtensionAPI,
	type ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import { AsyncLocalStorage } from "node:async_hooks";
import {
	buildInquiryCorrection,
	inquiryFailureSummary,
	type InquiryRejection,
	runMemoryPrivateInquiry,
} from "pi-extension-utils/private-inquiry-feedback";
import { Type } from "typebox";
import {
	loadConfig,
	resolveAuditPrompt,
	resolveAuditToolDenylist,
} from "../config.ts";
import type { QuestionData } from "../tool/types.ts";
import {
	captureAuditAnchor,
	createPrivateFork,
	reviewMessages,
} from "./fork.ts";
import { buildAuditPrompt, DEFAULT_AUDIT_POLICY_PROMPT } from "./policy.ts";
import {
	AUDIT_DISPOSITION_ACTIONS,
	validateAuditOutcome,
	type ValidatedAuditOutcome,
} from "./result.ts";

const SUBMIT = "submit_question_audit";
const REVIEW_ATTEMPTS = 3;
const INVESTIGATION_ROUNDS = 10;

function invalid(rejection: InquiryRejection) {
	return { kind: "invalid" as const, error: "Invalid private Ask submission", rejection };
}
const submit = {
	name: SUBMIT,
	description:
		"Finish this private review with exactly one disposition per original question. Call alone.",
	parameters: Type.Object({
		schemaVersion: Type.Literal(1),
		dispositions: Type.Array(
			Type.Object({
				questionId: Type.String(),
				action: Type.Union(
					AUDIT_DISPOSITION_ACTIONS.map((a) => Type.Literal(a)),
				),
				basis: Type.String(),
				explanation: Type.Optional(Type.String()),
			}),
		),
	}),
};

export interface ReviewStep {
	attempt: number;
	attemptLimit: number;
	action: "model" | "evidence" | "verdict";
	round: number;
	roundLimit: number;
}

export interface ReviewInput {
	pi: ExtensionAPI;
	ctx: ExtensionToolContext;
	questions: QuestionData[];
	signal?: AbortSignal;
	toolCallId: string;
	onAttempt?: (attempt: number) => void;
	onStep?: (step: ReviewStep) => void;
}
type ReviewResult =
	| { status: "reviewed"; outcome: ValidatedAuditOutcome }
	| { status: "cancelled" }
	| { status: "failed"; message: string };

export async function auditQuestionnaire({
	pi,
	ctx,
	questions,
	signal,
	onAttempt,
	onStep,
}: ReviewInput): Promise<ReviewResult> {
	const config = loadConfig();
	const denied = new Set([
		"write",
		"edit",
		"ask_user_question",
		"request_user_input",
		"wait_for_user",
		SUBMIT,
		...resolveAuditToolDenylist(config),
	]);
	const blocked = (name: string) => denied.has(name);
	const helpers = ctx.tools.filter((t) => !blocked(t.name));
	const allowed = new Set(helpers.map((t) => t.name));
	const tools = helpers.map(({ name, description, parameters }) => ({
		name,
		description,
		parameters,
	}));
	const model = ctx.model;
	if (!model) return { status: "failed", message: "No parent model selected" };
	const thinking = pi.getThinkingLevel();
	const systemPrompt = ctx.getSystemPrompt();
	const prompt = buildAuditPrompt(
		questions,
		resolveAuditPrompt(config) ?? DEFAULT_AUDIT_POLICY_PROMPT,
	);
	let anchor: ReturnType<typeof captureAuditAnchor> | undefined;
	let remaining = INVESTIGATION_ROUNDS;
	// Tool-call IDs are provider controlled and may collide with native nested IDs.
	// Scope only our actual dispatch chain; siblings on the same session remain unaffected.
	const dispatch = new AsyncLocalStorage<boolean>();
	const unhook = pi.on("tool_call", (e) => {
		if (dispatch.getStore() && blocked(e.toolName))
			return { block: true, reason: "Unavailable during private Ask review" };
	});
	try {
		const result = await runMemoryPrivateInquiry<ValidatedAuditOutcome>({
			wholeAttemptLimit: REVIEW_ATTEMPTS,
			...(signal ? { signal } : {}),
			onProgress: ({ wholeAttempt }) => onAttempt?.(wholeAttempt),
			async runAttempt(attempt, rejection, finalization) {
				const report = (action: ReviewStep["action"], round: number, roundLimit: number) => {
					try { onStep?.({ attempt, attemptLimit: REVIEW_ATTEMPTS, action, round, roundLimit }); }
					catch { /* A display failure must not consume a review attempt. */ }
				};
				let child: ReturnType<typeof createPrivateFork>;
				try {
					anchor ??= captureAuditAnchor(ctx.sessionManager);
					child = createPrivateFork(anchor);
				} catch {
					return { kind: "setup-error", error: "Could not create Ask review fork" };
				}
				const correction = rejection === undefined ? "" : buildInquiryCorrection(rejection, {
					kind: "tool", tool: SUBMIT,
					schemaReminder: "Submit schemaVersion 1 and exactly one complete disposition per original question. The shared investigation allowance is unchanged.",
				});
				child.appendMessage({
					role: "user",
					content: correction ? `${prompt}\n\n${correction}` : prompt,
					timestamp: Date.now(),
				});
				let window: ReturnType<typeof finalization.open>;
				let lastInvalid: ReturnType<typeof invalid> | undefined;
				let didInvestigate = false;
				for (;;) {
					signal?.throwIfAborted();
					const terminal = remaining === 0;
					if (!terminal) {
						remaining--;
						didInvestigate = true;
						report("model", INVESTIGATION_ROUNDS - remaining, INVESTIGATION_ROUNDS);
					} else if (didInvestigate) {
						window ??= finalization.open();
						const round = window?.next();
						if (round === undefined) return lastInvalid ?? invalid({ kind: "missing-submission" });
						const instruction = "The investigation allowance is exhausted. Use the evidence already collected and call submit_question_audit alone now.";
						const feedback = lastInvalid && buildInquiryCorrection(lastInvalid.rejection, {
							kind: "tool", tool: SUBMIT,
							schemaReminder: "Submit schemaVersion 1 and exactly one complete disposition per original question.",
						});
						child.appendMessage({ role: "user", content: feedback ? `${instruction}\n\n${feedback}` : instruction, timestamp: Date.now() });
						// The shared finalization window enforces five rounds but only exposes the ordinal.
						report("verdict", round, 5);
					} else {
						// A fresh child after investigation exhaustion gets one submission, not another window.
						report("verdict", 1, 1);
					}
					const reply = await ctx.modelRegistry
						.streamSimple(
							model,
							{
								systemPrompt,
								messages: reviewMessages(
									child,
									pi.getSettings().images?.blockImages === true,
								),
								tools: terminal ? [submit] : [...tools, submit],
							},
							{
								signal,
								maxRetries: 0,
								sessionId: child.getSessionId(),
								reasoning: thinking === "off" ? undefined : thinking,
							},
						)
						.result();
					signal?.throwIfAborted();
					if (reply.stopReason === "error" || reply.stopReason === "aborted") {
						return { kind: "execution-error", error: "Ask review model request failed" };
					}
					const calls = reply.content.filter((c) => c.type === "toolCall");
					let rejected: InquiryRejection | undefined;
					if (calls.length === 1 && calls[0].name === SUBMIT) {
						const verdict = validateAuditOutcome(calls[0].arguments, questions);
						if (verdict.ok) return { kind: "decision", decision: verdict.outcome };
						rejected = verdict.rejection ?? { kind: "schema" };
					} else {
						const submissions = calls.filter((call) => call.name === SUBMIT).length;
						if (submissions) rejected = { kind: submissions > 1 ? "multiple-submissions" : "mixed-submission" };
						else if (!calls.length) rejected = { kind: "missing-submission" };
						else if (calls.some((c) => !allowed.has(c.name))) rejected = { kind: "forbidden-tool" };
						else if (terminal) rejected = { kind: "evidence-budget" };
					}
					if (rejected !== undefined) {
						lastInvalid = invalid(rejected);
						if (remaining === 0 && didInvestigate) {
							// A rejected batch had no tool effects; do not replay orphan tool calls.
							const content = reply.content.filter((part) => part.type === "text");
							if (content.length) child.appendMessage({ ...reply, stopReason: "stop", content });
							continue;
						}
						return lastInvalid;
					}
					child.appendMessage(reply);
					report("evidence", INVESTIGATION_ROUNDS - remaining, INVESTIGATION_ROUNDS);
					for (const call of calls) {
						signal?.throwIfAborted();
						const response = await dispatch.run(true, () =>
							ctx.executeTool(call.name, call.arguments, { signal }),
						);
						signal?.throwIfAborted();
						child.appendMessage({
							role: "toolResult",
							toolCallId: call.id,
							toolName: call.name,
							content: response.result.content,
							isError: response.isError,
							timestamp: Date.now(),
						});
					}
				}
			},
		});
		if (result.kind === "decision") return { status: "reviewed", outcome: result.decision };
		if (result.kind === "cancelled") return { status: "cancelled" };
		return { status: "failed", message: inquiryFailureSummary(result.kind === "invalid" ? "invalid" : result.kind === "setup-error" ? "setup" : "execution") };
	} finally {
		unhook();
		dispatch.disable();
	}
}
