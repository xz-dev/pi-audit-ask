import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { auditQuestionnaire, type ReviewInput } from "./index.ts";
import { validateAuditOutcome } from "./result.ts";
import * as config from "../config.ts";

const Q = [
	{
		header: "Scope",
		question: "Per project?",
		options: [
			{ label: "A", description: "a" },
			{ label: "B", description: "b" },
		],
	},
];
const verdict = {
	schemaVersion: 1,
	dispositions: [
		{
			questionId: "q1",
			action: "resolved",
			basis: "The user explicitly requested project scope.",
		},
	],
};
const call = (name: string, args: object = {}, id = name) => ({
	type: "toolCall",
	id,
	name,
	arguments: args,
});
const submit = () => [call("submit_question_audit", verdict)];
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { force: true, recursive: true });
	vi.restoreAllMocks();
});

function fixture(
	plan: (round: number) => unknown[],
	cfg: config.AskUserQuestionConfig = {},
) {
	const dir = mkdtempSync(join(tmpdir(), "ask-controls-"));
	dirs.push(dir);
	const parent = SessionManager.create(dir, dir);
	parent.appendMessage({
		role: "user",
		content: "Inherited scope from parent.",
		timestamp: 1,
	});
	vi.spyOn(config, "loadConfig").mockReturnValue(cfg);
	const requests: Array<{
		context: { messages: unknown[]; tools: Array<{ name: string }> };
		options: { sessionId: string };
	}> = [];
	const controller = new AbortController(),
		nested = vi.fn(async (name: string) => ({
			result: { content: [{ type: "text", text: `evidence:${name}` }] },
			isError: false,
		}));
	const off = vi.fn();
	type Event = {
		toolCallId?: string;
		parentToolCallId?: string;
		toolName: string;
	};
	const handlers = new Map<string, (e: Event) => unknown>();
	const onAttempt = vi.fn();
	const onStep = vi.fn<NonNullable<ReviewInput["onStep"]>>();
	const inputs = {
		onAttempt,
		onStep,
		toolCallId: "parent-ask",
		questions: Q,
		signal: controller.signal,
		pi: {
			getThinkingLevel: () => "off",
			getSettings: () => ({ images: { blockImages: true } }),
			on: (event: string, cb: (e: Event) => unknown) => {
				handlers.set(event, cb);
				return event === "tool_call" ? off : () => {};
			},
		},
		ctx: {
			sessionManager: parent,
			model: { id: "fixture", provider: "fixture" },
			getSystemPrompt: () => "Inherited system",
			tools: [
				"lookup",
				"bash",
				"write",
				"edit",
				"ask_user_question",
				"request_user_input",
				"wait_for_user",
				"user_denied",
			].map((name) => ({
				name,
				description: name,
				parameters: { type: "object", properties: {} },
			})),
			executeTool: nested,
			modelRegistry: {
				streamSimple: (
					_model: unknown,
					context: (typeof requests)[number]["context"],
					options: (typeof requests)[number]["options"],
				) => {
					requests.push({ context, options });
					return {
						result: async () => ({
							role: "assistant",
							api: "fixture",
							model: "fixture",
							provider: "fixture",
							stopReason: "toolUse",
							timestamp: Date.now(),
							content: plan(requests.length),
						}),
					};
				},
			},
		},
	} as unknown as ReviewInput;
	return {
		run: () => auditQuestionnaire(inputs),
		onAttempt,
		steps: () => onStep.mock.calls.map(([step]) => step),
		entries: () => readdirSync(dir).sort(),
		requests,
		nested,
		controller,
		parent,
		off,
		event: (kind: string, e: Event) => handlers.get(kind)?.(e),
		hook: (e: Event) => handlers.get("tool_call")?.(e),
	};
}

it("counts rounds across attempts, not helper calls, then exposes only the private submit function", async () => {
	const h = fixture((n) =>
		n === 11
			? submit()
			: n === 4
				? [{ type: "text", text: "not a result" }]
				: [call("lookup", {}, "a" + n), call("lookup", {}, "b" + n)],
	);
	expect(await h.run()).toMatchObject({ status: "reviewed", outcome: verdict });
	expect(h.requests).toHaveLength(11);
	expect(h.nested).toHaveBeenCalledTimes(18);
	expect(h.steps().filter(step => step.round === 3)).toEqual([
		{ attempt: 1, attemptLimit: 3, action: "model", round: 3, roundLimit: 10 },
		{ attempt: 1, attemptLimit: 3, action: "evidence", round: 3, roundLimit: 10 },
	]);
	expect(h.steps().slice(-3)).toMatchObject([
		{ attempt: 2, action: "model", round: 10, roundLimit: 10 },
		{ attempt: 2, action: "evidence", round: 10, roundLimit: 10 },
		{ attempt: 2, action: "verdict", round: 1, roundLimit: 5 },
	]);
	expect(new Set(h.requests.map((r) => r.options.sessionId)).size).toBe(2);
	expect(h.requests[10].context.tools.map((t) => t.name)).toEqual([
		"submit_question_audit",
	]);
	expect(h.requests[10].options.sessionId).toBe(h.requests[9].options.sessionId);
	expect(JSON.stringify(h.requests[10].context.messages)).toMatch(/call submit_question_audit alone now/);
	expect(h.off).toHaveBeenCalledOnce();
});

it("reasks the next memory child for an omitted disposition without writing a session file", async () => {
	const h = fixture((round) => round === 1 ? [call("submit_question_audit", { schemaVersion: 1, dispositions: [] })] : submit());
	const before = h.entries();
	expect(await h.run()).toMatchObject({ status: "reviewed", outcome: verdict });
	expect(h.onAttempt.mock.calls).toEqual([[1], [2]]);
	expect(h.requests[0].options.sessionId).not.toBe(h.requests[1].options.sessionId);
	const retry = JSON.stringify(h.requests[1].context.messages);
	expect(retry).toContain("Missing q1.disposition.");
	expect(retry).toContain("Call submit_question_audit alone");
	expect(h.entries()).toEqual(before);
});

it("does not expose provider failures in either the retry prompt or final output", async () => {
	const h = fixture(() => { throw new Error("PROVIDER-SECRET /fake/private.jsonl"); });
	const result = await h.run();
	expect(result).toEqual({ status: "failed", message: "Private review ended in an execution error" });
	expect(h.requests).toHaveLength(3);
	expect(h.onAttempt.mock.calls).toEqual([[1], [2], [3]]);
	for (const request of h.requests) {
		expect(JSON.stringify(request.context.messages)).not.toMatch(/PROVIDER-SECRET|private\.jsonl|The previous response|did not match the required schema/);
	}
});

it("rejects mixed result/helper batches before any effect and exhausts exactly three attempts", async () => {
	const h = fixture(() => [call("lookup"), ...submit()]);
	expect((await h.run()).status).toBe("failed");
	expect(h.requests).toHaveLength(3);
	expect(h.nested).not.toHaveBeenCalled();
});

it("uses private ancestry, a replacement policy and Pi-callable tools minus the local denylist", async () => {
	const h = fixture((n) => (n === 1 ? [call("lookup")] : submit()), {
		auditPrompt: "CUSTOM GUIDANCE",
		auditToolDenylist: ["user_denied"],
	});
	expect((await h.run()).status).toBe("reviewed");
	expect(h.requests[0].context.tools.map((t) => t.name)).toEqual([
		"lookup",
		"bash",
		"submit_question_audit",
	]);
	const before = JSON.stringify(h.requests[0].context.messages);
	expect(before).toContain("Inherited scope from parent.");
	expect(before).toContain("CUSTOM GUIDANCE");
	expect(before).not.toContain("Decision policy:");
	expect(JSON.stringify(h.requests[1].context.messages)).toContain(
		"evidence:lookup",
	);
	expect(h.requests[0].options.sessionId).not.toBe(h.parent.getSessionId());
	expect(JSON.stringify(h.parent.getEntries())).not.toContain(
		"CUSTOM GUIDANCE",
	);
});

it("limits denial to the audit dispatch even for identical active parent IDs", async () => {
	const entered = Promise.withResolvers<void>(),
		release = Promise.withResolvers<void>();
	const h = fixture((n) => (n === 1 ? [call("lookup")] : submit()));
	const blockedCall = { parentToolCallId: "parent-ask/1", toolName: "write" };
	let inside: unknown;
	h.nested.mockImplementationOnce(async () => {
		h.event("tool_execution_start", {
			parentToolCallId: "parent-ask",
			toolCallId: "parent-ask/1",
			toolName: "lookup",
		});
		await Promise.resolve();
		inside = h.hook(blockedCall);
		entered.resolve();
		await release.promise;
		return { result: { content: [] }, isError: false };
	});
	const evaluating = h.run();
	await entered.promise;
	const outside = h.hook(blockedCall);
	release.resolve();
	expect((await evaluating).status).toBe("reviewed");
	expect(inside).toMatchObject({ block: true });
	expect(outside).toBeUndefined();
});

it("discards a valid-looking result after cancellation without retrying", async () => {
	const h = fixture(() => {
		h.controller.abort();
		return submit();
	});
	expect(await h.run()).toEqual({ status: "cancelled" });
	expect(h.requests).toHaveLength(1);
	expect(h.off).toHaveBeenCalledOnce();
});

it("can submit on the fifth window round without retrying or replaying rejected tool calls", async () => {
	const h = fixture((round) => {
		if (round <= 10) return [call("lookup", {}, `read-${round}`)];
		if (round === 15) return submit();
		return [call("lookup", {}, "never-dispatched"), ...submit()];
	});
	expect(await h.run()).toMatchObject({ status: "reviewed", outcome: verdict });
	expect(h.requests).toHaveLength(15);
	expect(h.onAttempt.mock.calls).toEqual([[1]]);
	expect(new Set(h.requests.map((r) => r.options.sessionId)).size).toBe(1);
	expect(h.nested).toHaveBeenCalledTimes(10);
	for (const entry of h.requests.slice(10)) {
		expect(entry.context.tools.map(({ name }) => name)).toEqual(["submit_question_audit"]);
		expect(JSON.stringify(entry.context.messages)).not.toContain("never-dispatched");
	}
	expect(JSON.stringify(h.requests[14].context.messages)).toContain("Call submit_question_audit alone");
});

it("uses the existing retry only after the five window rounds and never reopens it", async () => {
	const h = fixture(() => [call("lookup")]);
	expect((await h.run()).status).toBe("failed");
	expect(h.nested).toHaveBeenCalledTimes(10);
	expect(h.requests.slice(10).every((r) => r.context.tools.length === 1)).toBe(true);
	expect(h.requests).toHaveLength(17);
	expect(h.steps().slice(-3)).toMatchObject([
		{ attempt: 1, action: "verdict", round: 5, roundLimit: 5 },
		{ attempt: 2, action: "verdict", round: 1, roundLimit: 1 },
		{ attempt: 3, action: "verdict", round: 1, roundLimit: 1 },
	]);
	const original = h.requests[0].options.sessionId;
	expect(h.requests.slice(0, 15).every((r) => r.options.sessionId === original)).toBe(true);
	expect(h.requests.slice(15).every((r) => r.options.sessionId !== original)).toBe(true);
});

it("accepts only a complete mapping with unique original ids and conditional explanations", () => {
	const [valid] = verdict.dispositions;
	for (const dispositions of [
		[],
		[valid, valid],
		[{ ...valid, questionId: "q9" }],
		[{ ...valid, basis: "" }],
		[{ ...valid, explanation: "extra" }],
		[{ ...valid, action: "keep_with_explanation" }],
	])
		expect(validateAuditOutcome({ schemaVersion: 1, dispositions }, Q).ok).toBe(
			false,
		);
	expect(validateAuditOutcome("printed prose", Q).ok).toBe(false);
});
