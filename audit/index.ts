import {
	convertToLlm,
	type ExtensionAPI,
	type ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	loadConfig,
	resolveAuditPrompt,
	resolveAuditToolDenylist,
} from "../config.ts";
import type { QuestionData } from "../tool/types.ts";
import { captureAuditAnchor, createPrivateFork } from "./fork.ts";
import { buildAuditPrompt, DEFAULT_AUDIT_POLICY_PROMPT } from "./policy.ts";
import {
	AUDIT_DISPOSITION_ACTIONS,
	validateAuditOutcome,
	type ValidatedAuditOutcome,
} from "./result.ts";

const SUBMIT = "submit_question_audit";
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

export interface ReviewInput {
	pi: ExtensionAPI;
	ctx: ExtensionToolContext;
	questions: QuestionData[];
	signal?: AbortSignal;
	toolCallId: string;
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
	toolCallId,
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
	let remaining = 10;
	let lastFailure = "No valid audit result";
	// A permitted orchestrator can itself use nested dispatch. Apply the same name policy to descendants of this Ask only.
	const unhook = pi.on("tool_call", (e) => {
		if (
			e.parentToolCallId &&
			(e.parentToolCallId === toolCallId ||
				e.parentToolCallId.startsWith(toolCallId + "/")) &&
			blocked(e.toolName)
		)
			return { block: true, reason: "Unavailable during private Ask review" };
	});
	try {
		for (let attempt = 0; attempt < 3; attempt++) {
			let fork: ReturnType<typeof createPrivateFork> | undefined;
			try {
				signal?.throwIfAborted();
				anchor ??= captureAuditAnchor(ctx.sessionManager);
				fork = createPrivateFork(anchor);
				const child = fork.sessionManager;
				child.appendMessage({
					role: "user",
					content: prompt,
					timestamp: Date.now(),
				});
				for (;;) {
					signal?.throwIfAborted();
					const terminal = remaining === 0;
					if (!terminal) remaining--;
					const reply = await ctx.modelRegistry
						.streamSimple(
							model,
							{
								// Pi persists tool-declaration changes as system messages. Replaying those here
								// would re-declare parent tools after our private list. getSystemPrompt() already
								// captures the effective system instructions; retain the conversational ancestry.
								systemPrompt,
								messages: convertToLlm(
									child.buildSessionContext().messages,
								).filter((m) => m.role !== "system"),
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
					if (reply.stopReason === "error" || reply.stopReason === "aborted")
						throw new Error(
							reply.errorMessage || "Review model request failed",
						);
					child.appendMessage(reply);
					const calls = reply.content.filter((c) => c.type === "toolCall");
					if (calls.length === 1 && calls[0].name === SUBMIT) {
						const verdict = validateAuditOutcome(calls[0].arguments, questions);
						if (!verdict.ok) throw new Error(verdict.error);
						return { status: "reviewed", outcome: verdict.outcome };
					}
					if (
						terminal ||
						!calls.length ||
						calls.some((c) => !allowed.has(c.name))
					)
						throw new Error(
							"Expected a permitted investigation batch or a single review submission",
						);
					for (const call of calls) {
						signal?.throwIfAborted();
						const response = await ctx.executeTool(call.name, call.arguments, {
							signal,
						});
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
			} catch (error) {
				if (signal?.aborted) return { status: "cancelled" };
				lastFailure = error instanceof Error ? error.message : "Review failed";
			} finally {
				fork?.dispose();
			}
		}
		return { status: "failed", message: lastFailure };
	} finally {
		unhook();
	}
}
