import { createEventBus } from "@earendil-works/pi-coding-agent";
import { createMockPi, createMockCtx } from "@juicesharp/rpiv-test-utils";
import { expect, it, vi } from "vitest";
import {
	registerAskUserQuestionTool,
	type ReviewAsk,
} from "./ask-user-question.ts";
import {
	ASK_USER_PROMPT_EVENT,
	ASK_USER_BLOCKED_EVENT,
	ASK_USER_ANSWER_EVENT,
	ASK_USER_ANSWER_RESULT_EVENT,
} from "./events.ts";

const questions = ["Internal", "Decision"].map((header) => ({
	header,
	question: header + "?",
	options: [
		{ label: "A", description: "a" },
		{ label: "B", description: "b", preview: "preview" },
	],
}));
const suppressed = {
	questionId: "q1",
	action: "delegate" as const,
	basis: "internal choice",
};
const kept = {
	questionId: "q2",
	action: "keep_with_explanation" as const,
	basis: "high impact",
	explanation: "This affects all projects.",
};
function fixture(review: ReviewAsk, mode: "rpc" | "tui" = "rpc") {
	const bus = createEventBus();
	const { pi, captured } = createMockPi({ events: bus } as never);
	registerAskUserQuestionTool(pi, review);
	const prompt = vi.fn(),
		blocked = vi.fn(),
		select = vi.fn(async () => "B"),
		custom = vi.fn(),
		update = vi.fn();
	bus.on(ASK_USER_PROMPT_EVENT, prompt);
	bus.on(ASK_USER_BLOCKED_EVENT, blocked);
	const ctx = createMockCtx({
		hasUI: true,
		mode,
		ui: { select, input: vi.fn(), custom } as never,
	});
	const abort = new AbortController();
	const run = (qs = questions, id = "tc") =>
		captured.tools.get("ask_user_question")!.execute!(
			id,
			{ questions: qs } as never,
			abort.signal,
			partial => update(id, partial),
			ctx as never,
		);
	return { bus, prompt, blocked, select, custom, update, run, abort };
}

it("does not open an external answer channel before review; publishes only the retained question to RPC", async () => {
	const gate = Promise.withResolvers<Awaited<ReturnType<ReviewAsk>>>();
	const h = fixture(() => gate.promise);
	const done = h.run();
	expect(h.update).not.toHaveBeenCalled(); // Explicit RPC has no terminal card.
	expect(h.prompt).not.toHaveBeenCalled();
	expect(h.blocked).not.toHaveBeenCalled();
	const verdict = vi.fn();
	h.bus.on(ASK_USER_ANSWER_RESULT_EVENT, verdict);
	h.bus.emit(ASK_USER_ANSWER_EVENT, {
		toolCallId: "tc",
		answers: [{ questionIndex: 0, optionIndexes: [1] }],
	});
	expect(verdict.mock.calls[0]?.[0]).toMatchObject({
		ok: false,
		code: "not_found",
	});
	gate.resolve({
		status: "reviewed",
		outcome: { schemaVersion: 1, dispositions: [kept, suppressed] },
	});
	const res = await done;
	const displayed = "This affects all projects.\n\nDecision?";
	expect(h.prompt.mock.calls[0]![0].questions).toMatchObject([
		{ header: "Decision", question: displayed },
	]);
	expect(h.select.mock.calls[0]![0]).toContain(displayed);
	expect(res.details).toMatchObject({
		answers: [
			{
				questionIndex: 1,
				question: displayed,
				answer: "B",
				preview: "preview",
			},
		],
		presentedQuestions: [{ originalIndex: 1, question: displayed }],
	});
	expect(JSON.stringify(res.content)).toContain("internal choice");
	expect(JSON.stringify(res.details.answers)).not.toContain("internal choice");
});

it("uses visible indexes for a synchronous external answer in TUI mode", async () => {
	const h = fixture(
		async () => ({
			status: "reviewed",
			outcome: { schemaVersion: 1, dispositions: [suppressed, kept] },
		}),
		"tui",
	);
	h.bus.on(ASK_USER_PROMPT_EVENT, () =>
		h.bus.emit(ASK_USER_ANSWER_EVENT, {
			toolCallId: "tc",
			answers: [{ questionIndex: 0, optionIndexes: [1] }],
		}),
	);
	const result = await h.run();
	expect(
		h.prompt.mock.calls[0]?.[0].questions.map(
			(q: { header: string }) => q.header,
		),
	).toEqual(["Decision"]);
	expect(result.details).toMatchObject({
		answers: [{ questionIndex: 1, answer: "B" }],
	});
});

it("does not publish on failure, cancellation, or when the batch is entirely resolved", async () => {
	for (const [status, review] of [
		["failed", async () => ({ status: "failed", message: "unavailable" })],
		["cancelled", async () => ({ status: "cancelled" })],
		[
			"reviewed",
			async () => ({
				status: "reviewed",
				outcome: {
					schemaVersion: 1,
					dispositions: [suppressed, { ...suppressed, questionId: "q2" }],
				},
			}),
		],
	] as const) {
		let retryLater: Parameters<ReviewAsk>[0]["onAttempt"];
		const h = fixture((input) => {
			retryLater = input.onAttempt;
			return (review as ReviewAsk)(input);
		}, "tui");
		const res = await h.run();
		retryLater?.(3);
		expect(h.update).toHaveBeenCalledOnce();
		expect(h.update.mock.lastCall?.[1].content[0].text).toBe("Reviewing questions");
		expect(h.prompt).not.toHaveBeenCalled();
		expect(h.blocked).not.toHaveBeenCalled();
		expect(h.custom).not.toHaveBeenCalled();
		expect(h.select).not.toHaveBeenCalled();
		expect(res.details).toMatchObject({
			answers: [],
			presentedQuestions: [],
			cancelled: status !== "reviewed",
		});
		expect(JSON.stringify(res.content)).not.toMatch(
			/User declined|User has answered/,
		);
	}
});

it("times each action separately and stops immediately when a pending review is cancelled", async () => {
	const gate = Promise.withResolvers<{ status: "cancelled" }>();
	let report: Parameters<ReviewAsk>[0]["onStep"];
	const h = fixture(({ onStep }) => {
		report = onStep;
		return gate.promise;
	}, "tui");
	vi.useFakeTimers();
	try {
		const done = h.run();
		const last = () => h.update.mock.lastCall?.[1].content[0].text;
		const counters = { attempt: 2, attemptLimit: 3, round: 4, roundLimit: 10 };
		report?.({ ...counters, action: "model" });
		vi.advanceTimersByTime(5000);
		expect(last()).toBe("Attempt 2/3 · Investigation 4/10 · Waiting for model reply · 5s");
		report?.({ ...counters, action: "evidence" });
		expect(last()).toBe("Attempt 2/3 · Investigation 4/10 · Checking evidence · 0s");
		vi.advanceTimersByTime(2000);
		expect(last()).toMatch(/Checking evidence · 2s$/);
		report?.({ ...counters, action: "verdict", round: 1, roundLimit: 5 });
		expect(last()).toBe("Attempt 2/3 · Submission 1/5 · Waiting for verdict · 0s");
		h.abort.abort();
		expect(vi.getTimerCount()).toBe(0);
		gate.resolve({ status: "cancelled" });
		await done;
	} finally {
		vi.useRealTimers();
	}
});

it("a failed audit clears only its own review status while another call is still retrying", async () => {
	const first = Promise.withResolvers<Awaited<ReturnType<ReviewAsk>>>();
	const second = Promise.withResolvers<Awaited<ReturnType<ReviewAsk>>>();
	const h = fixture(({ toolCallId, onAttempt }) => {
		if (toolCallId === "first") return first.promise;
		onAttempt?.(2);
		return second.promise;
	}, "tui");
	const failed = h.run(questions, "first");
	const stillReviewing = h.run(questions, "second");
	const phases = () => h.update.mock.calls.map(([id, partial]) => [id, partial.content[0].text]);
	expect(phases()).toEqual([
		["first", "Reviewing questions"], ["second", "Reviewing questions"], ["second", "Retrying review (2/3)"],
	]);
	first.resolve({ status: "failed", message: "Private review failed" });
	expect((await failed).details).toMatchObject({ error: "audit_failed" });
	expect(h.update).toHaveBeenCalledTimes(3);
	expect(h.prompt).not.toHaveBeenCalled();
	second.resolve({ status: "cancelled" });
	await stillReviewing;
	expect(h.update).toHaveBeenCalledTimes(3);
	expect(h.prompt).not.toHaveBeenCalled();
});

it("rejects invalid input without review, and ignores a result returned after abort", async () => {
	const gate = Promise.withResolvers<Awaited<ReturnType<ReviewAsk>>>();
	const review = vi.fn(() => gate.promise);
	const h = fixture(review);
	await h.run([]);
	expect(review).not.toHaveBeenCalled();
	const done = h.run();
	h.abort.abort();
	gate.resolve({
		status: "reviewed",
		outcome: { schemaVersion: 1, dispositions: [suppressed, kept] },
	});
	expect((await done).details).toMatchObject({
		cancelled: true,
		presentedQuestions: [],
	});
	expect(h.prompt).not.toHaveBeenCalled();
});
