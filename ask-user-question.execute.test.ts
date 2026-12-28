import { createMockCtx, createMockPi, mockStdout } from "@juicesharp/rpiv-test-utils";
import { describe, expect, it, vi } from "vitest";
import { BEL, registerAskUserQuestionTool as registerWithReview } from "./ask-user-question.ts";
import { keepAll, registerReviewedAsk as registerAskUserQuestionTool } from "./.test-fixtures/approved-ask.ts";
import { MAX_QUESTIONS, type QuestionnaireResult } from "./tool/types.ts";

type CustomFn = (...args: unknown[]) => Promise<unknown>;

function register() {
	const { pi, captured } = createMockPi();
	registerAskUserQuestionTool(pi);
	return captured.tools.get("ask_user_question")!;
}

function ctxWithCustom(result: QuestionnaireResult | null) {
	const custom = vi.fn(async () => result) as unknown as CustomFn;
	return createMockCtx({ hasUI: true, ui: { custom } as never });
}

const theme = {
	fg: (_color: string, s: string) => s, bg: (_color: string, s: string) => s,
	bold: (s: string) => s, strikethrough: (s: string) => s,
};

function ctxWithFrame(
	script: (draw: () => void, done: (value: QuestionnaireResult) => void, press: (key: string) => void) => Promise<void>,
	setStatus = vi.fn(),
) {
	const write = vi.fn();
	const terminal = { columns: 100, rows: 30, write };
	const custom = vi.fn((factory) => new Promise<QuestionnaireResult>((done, reject) => {
		const tui = { terminal, requestRender: vi.fn(), getFocusedComponent: () => component };
		const keys = { matches: (data: string, name: string) => data === "\r" && name === "tui.input.submit" };
		const component = factory(tui, theme, keys, done);
		void script(() => terminal.write(`\x1b[?2026h${component.render(100).join("\r\n")}\x1b[?2026l`), done, component.handleInput)
			.catch(reject);
	}));
	return { ctx: createMockCtx({ hasUI: true, ui: { custom, setStatus } as never }), write, terminal };
}

const BASE_PARAMS = {
	questions: [
		{
			question: "Which?",
			header: "Pick",
			options: [{ label: "A" }, { label: "B" }],
		},
	],
};

it("shows real phases and clears only the finished call's status", async () => {
	const { pi, captured } = createMockPi();
	const slow = Promise.withResolvers<void>();
	const slowUpdate = vi.fn();
	const fastUpdate = vi.fn();
	const setStatus = vi.fn();
	registerWithReview(pi, async ({ toolCallId, onAttempt }) => {
		if (toolCallId === "slow") {
			await slow.promise;
			return { status: "cancelled" };
		}
		onAttempt?.(2);
		return { status: "reviewed", outcome: { schemaVersion: 1, dispositions: [
			{ questionId: "q1", action: "keep", basis: "private-reason" },
		] } };
	});
	const last = (update: ReturnType<typeof vi.fn>) => update.mock.lastCall?.[0].content[0].text;
	const { ctx } = ctxWithFrame(async (draw, done) => {
		expect(last(fastUpdate)).toBe("Preparing questionnaire");
		expect(last(slowUpdate)).toBe("Reviewing questions");
		draw();
		await Promise.resolve();
		expect(last(fastUpdate)).toBe("Waiting for your answer");
		done({ answers: [], cancelled: true });
	}, setStatus);
	const ask = captured.tools.get("ask_user_question")!;
	const one = ask.execute?.("slow", BASE_PARAMS as never, undefined, slowUpdate, ctx as never);
	await ask.execute?.("fast", BASE_PARAMS as never, undefined, fastUpdate, ctx as never);
	expect(slowUpdate).toHaveBeenCalledOnce();
	expect(last(slowUpdate)).toBe("Reviewing questions");
	slow.resolve();
	await one;
	expect(setStatus).not.toHaveBeenCalled();
	expect(fastUpdate.mock.calls.map(([partial]) => partial.content[0].text)).toEqual([
		"Reviewing questions", "Retrying review (2/3)", "Preparing questionnaire", "Waiting for your answer",
	]);
	expect(JSON.stringify(fastUpdate.mock.calls)).not.toMatch(/Which\?|private-reason/);
});

describe("ask_user_question.execute — early returns", () => {
	it("returns cancelled result + ERROR_NO_UI when !hasUI", async () => {
		const tool = register();
		const ctx = createMockCtx({ hasUI: false });
		const r = await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ answers: [], cancelled: true, error: "no_ui" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("UI not available") });
	});

	it("returns cancelled result when any question has empty options", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const r = await tool.execute?.(
			"tc",
			{ questions: [{ question: "Q?", options: [] }] } as never,
			undefined as never,
			undefined as never,
			ctx as never,
		);
		expect(r?.details).toMatchObject({ cancelled: true, error: "empty_options" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("at least 2 options") });
	});

	it("returns ERROR_NO_QUESTIONS text when questions array is empty", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const r = await tool.execute?.(
			"tc",
			{ questions: [] } as never,
			undefined as never,
			undefined as never,
			ctx as never,
		);
		expect(r?.details).toMatchObject({ answers: [], cancelled: true, error: "no_questions" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("At least one question") });
	});

	it("returns error: too_many_questions when questions exceed MAX_QUESTIONS", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const tooMany = Array.from({ length: MAX_QUESTIONS + 1 }, (_, i) => ({
			question: `Q${i}?`,
			options: [{ label: "A" }],
		}));
		const r = await tool.execute?.(
			"tc",
			{ questions: tooMany } as never,
			undefined as never,
			undefined as never,
			ctx as never,
		);
		expect(r?.details).toMatchObject({ cancelled: true, error: "too_many_questions" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("At most") });
	});
});

describe("ask_user_question.execute — terminal attention", () => {
	it("rings only after the question frame, not at mount or on redraw", async () => {
		const stdout = mockStdout(true);
		try {
			const { ctx, write, terminal } = ctxWithFrame(async (draw, done) => {
				expect(stdout.stdoutWrite).not.toHaveBeenCalled();
				draw();
				await Promise.resolve();
				expect(stdout.stdoutWrite).toHaveBeenCalledExactlyOnceWith(BEL);
				draw();
				await Promise.resolve();
				done({ answers: [], cancelled: true });
			});
			const result = await register().execute?.("tc", BASE_PARAMS as never, undefined, undefined, ctx as never);
			expect(result?.details).toMatchObject({ presentationOutcome: "closed_unanswered" });
			expect(write.mock.invocationCallOrder[0]).toBeLessThan(stdout.stdoutWrite.mock.invocationCallOrder[0]);
			expect(stdout.stdoutWrite).toHaveBeenCalledTimes(1);
			expect(terminal.write).toBe(write);
		} finally {
			stdout.restore();
		}
	});

	it("notifies when the first frame already shows a focused custom answer", async () => {
		const { pi, captured } = createMockPi();
		registerAskUserQuestionTool(pi);
		const { ctx, write } = ctxWithFrame(async (draw, _done, press) => {
			press("3"); // Type something: enter custom input before the first paint.
			press("z");
			draw();
			await Promise.resolve();
			press("\r");
		});
		const result = await captured.tools.get("ask_user_question")?.execute?.("tc", BASE_PARAMS as never, undefined, undefined, ctx as never);
		expect(result?.details).toMatchObject({ cancelled: false, answers: [{ kind: "custom", answer: "z" }] });
		expect(write.mock.calls[0]?.[0]).toContain("Which?");
		expect(captured.eventsEmitted.get("pi:semantic-hook:v1")).toEqual([
			{ version: 1, name: "ask-user-question-shown", values: { QUESTION_1: "Which?" } },
		]);
	});

	it("does not ring after cancellation between mount and terminal write", async () => {
		const stdout = mockStdout(true);
		try {
			const abort = new AbortController();
			const { ctx } = ctxWithFrame(async (draw) => {
				abort.abort();
				draw();
			});
			const result = await register().execute?.("tc", BASE_PARAMS as never, abort.signal, undefined, ctx as never);
			expect(result?.details).toMatchObject({ presentationOutcome: "cancelled_before_display", presentedQuestions: [] });
			expect(stdout.stdoutWrite).not.toHaveBeenCalled();
		} finally {
			stdout.restore();
		}
	});

	it("does not write BEL for non-TTY, no-UI, or invalid requests", async () => {
		const tool = register();
		const ttyStdout = mockStdout(true);
		try {
			const noUi = createMockCtx({ hasUI: false });
			await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, noUi as never);

			const invalid = createMockCtx({ hasUI: true, ui: { custom: vi.fn() } as never });
			await tool.execute?.(
				"tc",
				{ questions: [] } as never,
				undefined as never,
				undefined as never,
				invalid as never,
			);

			expect(ttyStdout.stdoutWrite).not.toHaveBeenCalled();
		} finally {
			ttyStdout.restore();
		}

		const nonTtyStdout = mockStdout(false);
		try {
			const custom = vi.fn(async () => ({ answers: [], cancelled: true }));
			const nonTty = createMockCtx({ hasUI: true, ui: { custom } as never });
			await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, nonTty as never);

			expect(nonTtyStdout.stdoutWrite).not.toHaveBeenCalled();
		} finally {
			nonTtyStdout.restore();
		}
	});

	it("swallows a synchronous write failure and still clears blocked state", async () => {
		const stdout = mockStdout(true);
		stdout.stdoutWrite.mockImplementation(() => {
			throw new Error("EPIPE");
		});
		try {
			const mockEmit = vi.fn();
			const { pi, captured } = createMockPi({
				events: { emit: mockEmit, on: vi.fn(() => () => {}) },
			});
			registerAskUserQuestionTool(pi);
			const tool = captured.tools.get("ask_user_question")!;
			const { ctx } = ctxWithFrame(async (draw, done) => {
				draw();
				await Promise.resolve();
				done({ cancelled: false, answers: [{ questionIndex: 0, question: "Which?", kind: "option", answer: "A" }] });
			});

			const result = await tool.execute?.(
				"tc",
				BASE_PARAMS as never,
				undefined as never,
				undefined as never,
				ctx as never,
			);

			expect(result?.details).toMatchObject({ cancelled: false });
			expect(stdout.stdoutWrite).toHaveBeenCalledWith(BEL);
			expect(mockEmit).toHaveBeenNthCalledWith(2, "rpiv:ask-user:blocked", { active: true, toolCallId: "tc" });
			expect(mockEmit).toHaveBeenNthCalledWith(3, "herdr:blocked", {
				active: true,
				label: "Waiting for your answer",
			});
			expect(mockEmit).toHaveBeenNthCalledWith(4, "pi:semantic-hook:v1", {
				version: 1, name: "ask-user-question-shown", values: { QUESTION_1: "Which?" },
			});
			expect(mockEmit).toHaveBeenNthCalledWith(5, "rpiv:ask-user:blocked", { active: false, toolCallId: "tc" });
			expect(mockEmit).toHaveBeenNthCalledWith(6, "herdr:blocked", { active: false, label: undefined });
		} finally {
			stdout.restore();
		}
	});

	it("bounds extended question text without splitting a Unicode pair and ignores consumer failure", async () => {
		const prefix = "a".repeat(4094);
		const emit = vi.fn((channel) => {
			if (channel === "pi:semantic-hook:v1") throw new Error("consumer unavailable");
		});
		const { pi, captured } = createMockPi({ events: { emit, on: vi.fn(() => () => {}) } });
		registerAskUserQuestionTool(pi);
		const { ctx } = ctxWithFrame(async (draw, done) => {
			draw();
			await Promise.resolve();
			done({ cancelled: false, answers: [{ questionIndex: 0, question: prefix, kind: "option", answer: "A" }] });
		});
		const questions = [{ ...BASE_PARAMS.questions[0], question: `${prefix}🐈z` }];
		const result = await captured.tools.get("ask_user_question")?.execute?.("tc", { questions } as never, undefined, undefined, ctx as never);
		expect(result?.details).toMatchObject({ cancelled: false, answers: [{ answer: "A" }] });
		expect(emit).toHaveBeenCalledWith("pi:semantic-hook:v1", {
			version: 1, name: "ask-user-question-shown", values: { QUESTION_1: `${prefix}…` },
		});
	});

	it.each(["rpc", undefined])("does not send timed review steps or notifications to dialog hosts (mode: %s)", async (mode) => {
		const stdout = mockStdout(true);
		try {
			const emit = vi.fn();
			const { pi, captured } = createMockPi({ events: { emit, on: vi.fn(() => () => {}) } });
			registerWithReview(pi, async input => {
				input.onAttempt?.(2);
				input.onStep?.({ attempt: 2, attemptLimit: 3, action: "model", round: 2, roundLimit: 10 });
				return keepAll(input);
			});
			const update = vi.fn();
			const select = vi.fn(async () => undefined);
			const custom = vi.fn(async () => undefined);
			const ctx = createMockCtx({ hasUI: true, mode, ui: { custom, select, input: vi.fn() } as never });
			await captured.tools.get("ask_user_question")?.execute?.("tc", BASE_PARAMS as never, undefined, update, ctx);
			expect(update.mock.calls.map(([partial]) => partial.content[0].text)).toEqual(mode === "rpc" ? [] : [
				"Reviewing questions", "Retrying review (2/3)", "Preparing questionnaire",
			]);
			expect(select).toHaveBeenCalledOnce();
			expect(custom).toHaveBeenCalledTimes(mode === "rpc" ? 0 : 1);
			expect(emit.mock.calls.some(([name]) => name === "pi:semantic-hook:v1")).toBe(false);
			expect(stdout.stdoutWrite).not.toHaveBeenCalled();
		} finally {
			stdout.restore();
		}
	});

	it("swallows a failing TTY lookup and still opens the questionnaire", async () => {
		const stdout = mockStdout(() => {
			throw new Error("TTY lookup failed");
		});
		try {
			const tool = register();
			const custom = vi.fn(async () => ({ answers: [], cancelled: true }));
			const ctx = createMockCtx({ hasUI: true, ui: { custom } as never });

			await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, ctx as never);

			expect(custom).toHaveBeenCalledOnce();
			expect(stdout.stdoutWrite).not.toHaveBeenCalled();
		} finally {
			stdout.restore();
		}
	});
});

describe("ask_user_question.execute — ctx.ui.custom dispatch", () => {
	it("User cancels (cancelled: true) → decline envelope", async () => {
		const tool = register();
		const ctx = ctxWithCustom({ answers: [], cancelled: true });
		const r = await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("declined") });
	});

	it("Normal selection → CC envelope wrapper with quoted question and answer", async () => {
		const tool = register();
		const ctx = ctxWithCustom({
			cancelled: false,
			answers: [{ questionIndex: 0, question: "Which?", kind: "option", answer: "A" }],
		});
		const r = await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, ctx as never);
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining('"Which?"="A"') });
		expect(r?.content[0]).toMatchObject({
			text: expect.stringMatching(/^User has answered your questions:/),
		});
	});

	it("Custom typed answer sets kind:'custom'", async () => {
		const tool = register();
		const ctx = ctxWithCustom({
			cancelled: false,
			answers: [{ questionIndex: 0, question: "Which?", kind: "custom", answer: "typed" }],
		});
		const r = await tool.execute?.("tc", BASE_PARAMS as never, undefined as never, undefined as never, ctx as never);
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining('"Which?"="typed"') });
	});

	it("multi-select envelope includes selected labels and custom text", async () => {
		// The TUI and RPC paths both return kind:"multi" with selected labels in
		// `selected` and optional custom text in `answer`.
		const tool = register();
		const ctx = ctxWithCustom({
			cancelled: false,
			answers: [{ questionIndex: 0, question: "Pick?", kind: "multi", selected: ["A"], answer: "typed" }],
		});
		const params = {
			questions: [{ question: "Pick?", header: "H", multiSelect: true, options: [{ label: "A" }, { label: "B" }] }],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining('"Pick?"="A, typed"') });
	});
});

describe("ask_user_question.execute — undefined result from ctx.ui.custom (RPC/ACP hosts)", () => {
	// A TUI questionnaire always resolves a result object (cancel included), so
	// custom() resolving undefined means "host cannot render" (issue #78). With
	// select/input available the dialog walker takes over (see
	// rpc-fallback.test.ts); this error is the last resort for hosts with no
	// usable primitive at all — and it must never read as a user decline.
	it("returns error: no_custom_ui (not a decline) when custom resolves undefined and no dialog primitives exist", async () => {
		const tool = register();
		const custom = vi.fn(async () => undefined) as unknown as CustomFn;
		const ctx = createMockCtx({
			hasUI: true,
			ui: { custom, select: undefined, input: undefined } as never,
		});
		const params = {
			questions: [{ question: "Q?", header: "H", options: [{ label: "A" }, { label: "B" }] }],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ answers: [], cancelled: true, error: "no_custom_ui" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("cannot render the questionnaire") });
		expect(r?.content[0]).toMatchObject({ text: expect.not.stringContaining("declined") });
	});
});

describe("ask_user_question.execute — new runtime guards (CC parity)", () => {
	it("widens empty_options check to < MIN_OPTIONS (single-option rejected)", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const params = { questions: [{ question: "Q?", header: "H", options: [{ label: "A" }] }] };
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true, error: "empty_options" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("at least 2 options") });
	});

	it("returns error: duplicate_question when two questions share text", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const params = {
			questions: [
				{ question: "Same?", header: "H1", options: [{ label: "A" }, { label: "B" }] },
				{ question: "Same?", header: "H2", options: [{ label: "C" }, { label: "D" }] },
			],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true, error: "duplicate_question" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("Question text must be unique") });
	});

	it("returns error: duplicate_option_label when two options in a question share label", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const params = {
			questions: [
				{
					question: "Pick?",
					header: "Pick",
					options: [{ label: "A" }, { label: "A" }],
				},
			],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true, error: "duplicate_option_label" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("Option labels must be unique") });
	});

	it("returns error: reserved_label when an option uses 'Other' / 'Type something.'", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const params = {
			questions: [
				{
					question: "Pick?",
					header: "Pick",
					options: [{ label: "Other" }, { label: "B" }],
				},
			],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true, error: "reserved_label" });
		expect(r?.content[0]).toMatchObject({ text: expect.stringContaining("reserved") });
	});

	it("rejects 'Type something.' as a reserved label even on multiSelect questions (Decision 9)", async () => {
		const tool = register();
		const ctx = ctxWithCustom(null);
		const params = {
			questions: [
				{
					question: "Pick?",
					header: "Pick",
					multiSelect: true,
					options: [{ label: "Type something." }, { label: "B" }],
				},
			],
		};
		const r = await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);
		expect(r?.details).toMatchObject({ cancelled: true, error: "reserved_label" });
	});
});

describe("ask_user_question — registration", () => {
	it("registers a typebox schema with a top-level questions array", () => {
		const tool = register();
		expect(tool.name).toBe("ask_user_question");
		const props = (tool.parameters as unknown as { properties: Record<string, unknown> }).properties;
		expect(props).toHaveProperty("questions");
	});
});

describe("ask_user_question.execute — event emission", () => {
	function validParams() {
		return {
			questions: [
				{
					question: "Which library?",
					header: "Lib",
					options: [
						{ label: "React", description: "UI library" },
						{ label: "Vue", description: "Another UI library" },
					],
				},
			],
		};
	}

	function ctxWithCustomFn() {
		const custom = vi.fn(async () => ({ answers: [], cancelled: false }));
		const ctx = createMockCtx({ hasUI: true, ui: { custom } as never });
		return { custom, ctx };
	}

	it("emits ASK_USER_PROMPT event via pi.events.emit before showing dialog", async () => {
		const mockEmit = vi.fn();
		const { pi, captured } = createMockPi({
			events: { emit: mockEmit, on: vi.fn(() => () => {}) },
		});
		registerAskUserQuestionTool(pi);
		const tool = captured.tools.get("ask_user_question")!;
		const { custom, ctx } = ctxWithCustomFn();

		await tool.execute?.("tc", validParams() as never, undefined as never, undefined as never, ctx as never);

		expect(mockEmit).toHaveBeenCalledWith("rpiv:ask-user:prompt", {
			toolCallId: "tc",
			questions: [
				{
					question: "Which library?",
					header: "Lib",
					multiSelect: false,
					options: [
						{ label: "React", description: "UI library", hasPreview: false },
						{ label: "Vue", description: "Another UI library", hasPreview: false },
					],
				},
			],
		});

		expect(mockEmit).toHaveBeenNthCalledWith(2, "rpiv:ask-user:blocked", { active: true, toolCallId: "tc" });
		expect(mockEmit).toHaveBeenNthCalledWith(3, "herdr:blocked", { active: true, label: "Waiting for your answer" });
		expect(mockEmit).toHaveBeenNthCalledWith(4, "rpiv:ask-user:blocked", { active: false, toolCallId: "tc" });
		expect(mockEmit).toHaveBeenNthCalledWith(5, "herdr:blocked", { active: false, label: undefined });

		// All start events are emitted before the dialog; the clears follow it.
		expect(mockEmit.mock.invocationCallOrder[0]).toBeLessThan(custom.mock.invocationCallOrder[0]);
		expect(mockEmit.mock.invocationCallOrder[1]).toBeLessThan(custom.mock.invocationCallOrder[0]);
		expect(mockEmit.mock.invocationCallOrder[2]).toBeLessThan(custom.mock.invocationCallOrder[0]);
		expect(mockEmit.mock.invocationCallOrder[3]).toBeGreaterThan(custom.mock.invocationCallOrder[0]);
		expect(mockEmit.mock.invocationCallOrder[4]).toBeGreaterThan(custom.mock.invocationCallOrder[0]);
	});

	it("clears ask-user blocked lifecycle after cancellation and UI rejection", async () => {
		const mockEmit = vi.fn();
		const { pi, captured } = createMockPi({
			events: { emit: mockEmit, on: vi.fn(() => () => {}) },
		});
		registerAskUserQuestionTool(pi);
		const tool = captured.tools.get("ask_user_question")!;

		const cancelled = await tool.execute?.(
			"tc",
			validParams() as never,
			undefined as never,
			undefined as never,
			ctxWithCustom({ answers: [], cancelled: true }) as never,
		);
		expect(cancelled?.details).toMatchObject({ cancelled: true });

		const rejected = createMockCtx({
			hasUI: true,
			ui: {
				custom: vi.fn(async () => {
					throw new Error("UI failed");
				}),
			} as never,
		});
		const failed = await tool.execute?.("tc", validParams() as never, undefined, undefined, rejected as never);
		expect(failed).toMatchObject({
			content: [{ type: "text", text: "UI failed" }],
			details: { presentationOutcome: "display_failed", answers: [], presentedQuestions: [] },
			isError: true,
		});

		expect(mockEmit.mock.calls.filter(([name]) => name === "rpiv:ask-user:blocked")).toEqual([
			["rpiv:ask-user:blocked", { active: true, toolCallId: "tc" }],
			["rpiv:ask-user:blocked", { active: false, toolCallId: "tc" }],
			["rpiv:ask-user:blocked", { active: true, toolCallId: "tc" }],
			["rpiv:ask-user:blocked", { active: false, toolCallId: "tc" }],
		]);
	});

	it("does NOT emit event when UI is unavailable", async () => {
		const { pi, captured } = createMockPi();
		registerAskUserQuestionTool(pi);
		const tool = captured.tools.get("ask_user_question")!;

		// Use valid params so only !hasUI causes the early return
		const ctx = createMockCtx({ hasUI: false });
		await tool.execute?.("tc", validParams() as never, undefined as never, undefined as never, ctx as never);

		expect(captured.eventsEmitted.has("rpiv:ask-user:prompt")).toBe(false);
	});

	it("does NOT emit event when validation fails", async () => {
		const { pi, captured } = createMockPi();
		registerAskUserQuestionTool(pi);
		const tool = captured.tools.get("ask_user_question")!;

		const ctx = createMockCtx({ hasUI: true, ui: { custom: vi.fn() } as never });
		await tool.execute?.("tc", { questions: [] } as never, undefined as never, undefined as never, ctx as never);

		expect(captured.eventsEmitted.has("rpiv:ask-user:prompt")).toBe(false);
	});

	it("emits payload with all questions in order when multiple questions", async () => {
		const { pi, captured } = createMockPi();
		registerAskUserQuestionTool(pi);
		const tool = captured.tools.get("ask_user_question")!;
		const { ctx } = ctxWithCustomFn();

		const params = {
			questions: [
				{
					question: "Which framework?",
					header: "FW",
					options: [
						{ label: "React", description: "UI lib" },
						{ label: "Vue", description: "Another UI lib" },
					],
				},
				{
					question: "Which language?",
					header: "Lang",
					options: [
						{ label: "TS", description: "TypeScript" },
						{ label: "JS", description: "JavaScript" },
					],
				},
			],
		};

		await tool.execute?.("tc", params as never, undefined as never, undefined as never, ctx as never);

		expect(captured.eventsEmitted.has("rpiv:ask-user:prompt")).toBe(true);
		const payload = captured.eventsEmitted.get("rpiv:ask-user:prompt")![0] as Record<string, unknown>;
		expect(payload).toEqual({
			toolCallId: "tc",
			questions: [
				{
					question: "Which framework?",
					header: "FW",
					multiSelect: false,
					options: [
						{ label: "React", description: "UI lib", hasPreview: false },
						{ label: "Vue", description: "Another UI lib", hasPreview: false },
					],
				},
				{
					question: "Which language?",
					header: "Lang",
					multiSelect: false,
					options: [
						{ label: "TS", description: "TypeScript", hasPreview: false },
						{ label: "JS", description: "JavaScript", hasPreview: false },
					],
				},
			],
		});
	});
});
