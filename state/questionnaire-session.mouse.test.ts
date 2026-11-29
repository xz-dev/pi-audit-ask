import { initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { type TUI, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import { makeTheme } from "@juicesharp/rpiv-test-utils";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREVIEW_SCROLL_DOWN_KEY, DEFAULT_PREVIEW_SCROLL_UP_KEY, resolvePreviewScrollKeys } from "../config.ts";
import type { QuestionnaireResult, QuestionParams } from "../tool/types.ts";
import type { WrappingSelectItem } from "../view/components/wrapping-select.ts";
import type { PreviewClickZone } from "../view/preview-click-zones.ts";
import { QuestionnaireSession } from "./questionnaire-session.ts";

const DOWN = "\x1b[B";
const ENTER = "<ENTER>";

const LONG_PREVIEW = Array.from({ length: 60 }, (_, i) => `Preview line ${i + 1} of sixty.`).join("\n");

const params: QuestionParams = {
	questions: [
		{
			question: "Which?",
			header: "Pick",
			options: [
				{ label: "A", description: "a", preview: LONG_PREVIEW },
				{ label: "B", description: "b", preview: "short" },
			],
		},
	],
};

function itemsFor(value: QuestionParams): WrappingSelectItem[][] {
	return value.questions.map((question) => [
		...question.options.map((option) => ({
			kind: "option" as const,
			label: option.label,
			description: option.description,
		})),
		{ kind: "other" as const, label: "Type something." },
	]);
}

const keybindings = {
	matches(data: string, name: string): boolean {
		switch (name) {
			case "tui.select.up":
				return data === "\x1b[A";
			case "tui.select.down":
				return data === DOWN;
			case "tui.select.confirm":
				return data === ENTER;
			default:
				return false;
		}
	},
};

function makeSession(overrides: {
	params?: QuestionParams;
	columns?: number;
	rows?: number;
	previewScrollUpKey?: string;
	previewScrollDownKey?: string;
} = {}) {
	const sessionParams = overrides.params ?? params;
	const done = vi.fn<(result: QuestionnaireResult) => void>();
	const terminal = { columns: overrides.columns ?? 120, rows: overrides.rows ?? 40 };
	const session = new QuestionnaireSession({
		tui: {
			terminal,
			requestRender: vi.fn(),
		} as unknown as TUI,
		theme: makeTheme() as unknown as Theme,
		params: sessionParams,
		itemsByTab: itemsFor(sessionParams),
		done,
		keybindings,
		editInput: async () => undefined,
		collapseKey: "off",
		notesKey: "n",
		previewScrollUpKey: overrides.previewScrollUpKey ?? DEFAULT_PREVIEW_SCROLL_UP_KEY,
		previewScrollDownKey: overrides.previewScrollDownKey ?? DEFAULT_PREVIEW_SCROLL_DOWN_KEY,
		canReopenWhileHidden: false,
		rowBudget: (rows) => rows,
	});
	return { session, done, terminal };
}

function click(x: number, y: number, extra: Partial<TuiMouseEvent> = {}): TuiMouseEvent {
	return {
		type: "click",
		button: "left",
		x,
		y,
		screenX: x,
		screenY: y,
		width: 120,
		height: 40,
		shift: false,
		alt: false,
		ctrl: false,
		clickCount: 1,
		...extra,
	};
}

const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "");

/** Find the visible controls as a user would: by their copy, then by the border corners. */
function frame(session: QuestionnaireSession, width = 120) {
	const lines = session.component.render(width).map(strip);
	const zones: PreviewClickZone[] = [];
	for (const [row, line] of lines.entries()) {
		const indicator = /([▲▼]) \d+ lines hidden · click/.exec(line);
		if (indicator === null) continue;
		const direction = indicator[1] === "▲" ? "up" : "down";
		const start = line.lastIndexOf(direction === "up" ? "┌" : "└", indicator.index);
		const end = line.indexOf(direction === "up" ? "┐" : "┘", indicator.index);
		if (start >= 0 && end >= 0) {
			zones.push({
				direction,
				row,
				colStart: visibleWidth(line.slice(0, start)),
				colEnd: visibleWidth(line.slice(0, end)),
			});
		}
	}
	return { lines, zones };
}

function questionWithPreview(preview: string): QuestionParams {
	const question = params.questions[0]!;
	return { questions: [{ ...question, options: [{ ...question.options[0]!, preview }, question.options[1]!] }] };
}

describe("preview scroll by mouse click", () => {
	it("renders discoverable click targets with arrow, hidden count, key and click hint", () => {
		const { session } = makeSession();
		const { lines, zones } = frame(session);
		const down = zones.find((z) => z.direction === "down");
		expect(down).toBeDefined();
		const borderRow = lines[down!.row]!;
		expect(borderRow).toContain("▼");
		expect(borderRow).toContain("lines hidden");
		expect(borderRow).toContain("click");
		expect(borderRow).toContain("Alt+J");
		// At the top there is nothing above, so no up zone yet.
		expect(zones.some((z) => z.direction === "up")).toBe(false);
	});

	it("clicking the down zone scrolls the preview down stepwise, click-only, both ends reachable", () => {
		const { session } = makeSession();
		let { lines, zones } = frame(session);
		expect(lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(true);

		// Click down until the last content row is visible.
		let sawEnd = false;
		for (let i = 0; i < 60 && !sawEnd; i++) {
			const down = zones.find((z) => z.direction === "down");
			if (!down) break;
			expect(session.component.handleMouse?.(click(down.colStart + 2, down.row))).toEqual({ handled: true });
			({ lines, zones } = frame(session));
			sawEnd = lines.some((l) => l.includes("Preview line 60 of sixty"));
		}
		expect(sawEnd).toBe(true);
		// At the end the down zone is gone and the up zone is present instead.
		expect(zones.some((z) => z.direction === "down")).toBe(false);
		const up = zones.find((z) => z.direction === "up");
		expect(up).toBeDefined();

		// Click back up until the first row returns.
		let sawStart = false;
		for (let i = 0; i < 60 && !sawStart; i++) {
			const z = zones.find((zz) => zz.direction === "up");
			if (!z) break;
			expect(session.component.handleMouse?.(click(z.colStart + 2, z.row))).toEqual({ handled: true });
			({ lines, zones } = frame(session));
			sawStart = lines.some((l) => l.includes("Preview line 1 of sixty"));
		}
		expect(sawStart).toBe(true);
		expect(zones.some((z) => z.direction === "up")).toBe(false);
	});

	it('applies both clicks when Pi batches input before repainting', () => {
		const {session} = makeSession();
		const down=frame(session).zones.find(z=>z.direction==='down')!;
		for(let i=0;i<2;i++) expect(session.component.handleMouse?.(click(down.colStart,down.row))).toEqual({handled:true});
		const screen=frame(session).lines.join('\n');
		expect(screen).toContain('Preview line 3 of sixty');
		expect(screen).not.toContain('Preview line 2 of sixty');
	});

	it("clicking zones never selects, submits or moves the option focus", () => {
		const { session, done } = makeSession();
		const before = frame(session).lines.join("\n");
		expect(before).toContain("❯");
		for (let i = 0; i < 3; i++) {
			const { zones } = frame(session);
			const down = zones.find((z) => z.direction === "down");
			if (!down) break;
			session.component.handleMouse?.(click(down.colStart + 1, down.row));
		}
		expect(done).not.toHaveBeenCalled();
		// The selected option row is still Alpha (first option focused).
		const after = frame(session).lines.join("\n");
		const focusRow = after.split("\n").find((l) => l.includes("❯"));
		expect(focusRow).toContain("A");
	});

	it("ignores clicks outside the zones, non-left buttons, presses and wheel", () => {
		const { session } = makeSession();
		const { lines, zones } = frame(session);
		const firstVisible = lines.findIndex((l) => l.includes("Preview line 1 of sixty"));
		const down = zones.find((z) => z.direction === "down")!;
		// Outside the zone columns.
		expect(session.component.handleMouse?.(click(down.colEnd + 1, down.row))).toBeUndefined();
		// Inside the columns but wrong row.
		expect(session.component.handleMouse?.(click(down.colStart + 1, down.row + 1))).toBeUndefined();
		// Right button on the zone.
		expect(session.component.handleMouse?.(click(down.colStart + 1, down.row, { button: "right" }))).toBeUndefined();
		// Press rather than click.
		expect(session.component.handleMouse?.(click(down.colStart + 1, down.row, { type: "press" }))).toBeUndefined();
		// Wheel passes through for the host's transcript scroll.
		expect(session.component.handleMouse?.(click(down.colStart + 1, down.row, { type: "wheel" }))).toBeUndefined();
		expect(frame(session).lines.findIndex((l) => l.includes("Preview line 1 of sixty"))).toBe(firstVisible);
	});

	it("offers no zones for a fitting preview", () => {
		const fitting: QuestionParams = {
			questions: [
				{
					question: "Which?",
					header: "Pick",
					options: [
						{ label: "A", description: "a", preview: "two\nlines" },
						{ label: "B", description: "b" },
					],
				},
			],
		};
		const { session } = makeSession({ params: fitting });
		const { zones } = frame(session);
		expect(zones).toEqual([]);
	});

	it("follows the preview across an option switch", () => {
		const mixed: QuestionParams = {
			questions: [
				{
					question: "Which?",
					header: "Pick",
					options: [
						{ label: "A", description: "a", preview: "short" },
						{ label: "B", description: "b", preview: LONG_PREVIEW },
					],
				},
			],
		};
		const { session } = makeSession({ params: mixed });
		expect(frame(session).zones).toEqual([]); // Alpha fits — no zones
		session.dispatch(DOWN); // focus Beta (long preview)
		const { zones } = frame(session);
		expect(zones.some((z) => z.direction === "down")).toBe(true);
		const down = zones.find((z) => z.direction === "down")!;
		session.component.handleMouse?.(click(down.colStart + 1, down.row));
		expect(frame(session).lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(false);
		session.dispatch("\x1b[A"); // back to Alpha, before the next render
		expect(session.component.handleMouse?.(click(down.colStart + 1, down.row))).toBeUndefined();
		expect(frame(session).zones).toEqual([]);
	});

	it("preserves a typed custom-answer draft across click scrolling", () => {
		const { session } = makeSession();
		// Type a draft on the \"Type something.\" row, then navigate back without submitting.
		session.dispatch(DOWN);
		session.dispatch(DOWN); // focus the other row — input mode activates
		session.dispatch("hi");
		session.dispatch("\x1b[A"); // back to the options; the row keeps the draft
		session.dispatch("\x1b[A");
		// Click-scroll the preview down.
		const { lines, zones } = frame(session);
		expect(lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(true);
		const down = zones.find((z) => z.direction === "down");
		expect(down).toBeDefined();
		session.component.handleMouse?.(click(down!.colStart + 1, down!.row));
		expect(frame(session).lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(false);
		// Return to the custom row: the draft text is still there.
		session.dispatch(DOWN);
		session.dispatch(DOWN);
		expect(frame(session).lines.join("\n")).toContain("hi");
	});

	it("tracks the zones across a resize (re-render at a new width)", () => {
		const { session } = makeSession();
		const wide = frame(session, 120).zones.find((z) => z.direction === "down");
		expect(wide).toBeDefined();
		// Narrower pane width — the visible zones move with the new frame.
		const narrow = frame(session, 80).zones.find((z) => z.direction === "down");
		expect(narrow).toBeDefined();
		expect(session.component.handleMouse?.(click(narrow!.colStart + 1, narrow!.row))).toEqual({ handled: true });
		expect(frame(session, 80).lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(false);
	});

	it("works in the stacked layout (narrow terminal)", () => {
		const { session } = makeSession({ columns: 80 });
		const { lines, zones } = frame(session, 80);
		const down = zones.find((z) => z.direction === "down");
		expect(down).toBeDefined();
		expect(lines[down!.row]).toContain("▼");
		expect(session.component.handleMouse?.(click(down!.colStart + 1, down!.row))).toEqual({ handled: true });
		expect(frame(session, 80).lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(false);
	});

	it("keeps working after the keyboard scroll path was used", () => {
		const { session } = makeSession();
		// One keyboard step down, then click the rest of the way.
		session.dispatch("\x1bj"); // Alt+J: scroll one row without paging the transcript
		const afterKey = frame(session);
		expect(afterKey.lines.some((l) => l.includes("Preview line 1 of sixty"))).toBe(false);
		const down = afterKey.zones.find((z) => z.direction === "down");
		expect(down).toBeDefined();
		expect(session.component.handleMouse?.(click(down!.colStart + 1, down!.row))).toEqual({ handled: true });
	});

	it("remaps visible controls and discards clipped ones in the dialog's outer window", () => {
		const { session, terminal } = makeSession();
		const down = frame(session).zones.find((zone) => zone.direction === "down")!;
		expect(session.component.handleMouse?.(click(down.colStart, down.row))).toEqual({ handled: true });
		const uncut = frame(session);
		expect(uncut.zones.map((zone) => zone.direction)).toEqual(["up", "down"]);
		terminal.rows = 8;
		const clipped = frame(session);
		expect(clipped.lines).toHaveLength(8);
		expect(clipped.zones.map((zone) => zone.direction)).toEqual(["up"]);
		const up = clipped.zones[0]!;
		expect(up.row).not.toBe(uncut.zones[0]!.row);
		for (const row of clipped.lines.keys()) {
			if (row !== up.row) expect(session.component.handleMouse?.(click(up.colStart, row))).toBeUndefined();
		}
		expect(session.component.handleMouse?.(click(up.colStart, up.row))).toEqual({ handled: true });
		terminal.rows = 40;
		expect(frame(session).lines.join("\n")).toContain("Preview line 1 of sixty");
	});

	it("does not turn an option label or a fenced diagram into a click target", () => {
		initTheme();
		const fake = "└─▼─┘";
		const { session } = makeSession({
			params: {
				questions: [
					{
						...params.questions[0]!,
						options: [
							{ label: "diagram", description: "first", preview: `\`\`\`text\n${fake}\n\`\`\`` },
							{ label: fake, description: "second" },
						],
					},
				],
			},
		});
		const { lines, zones } = frame(session);
		const diagramRows = lines.flatMap((line, row) => {
			const start = line.indexOf(fake);
			return start === -1 ? [] : [click(visibleWidth(line.slice(0, start)) + 2, row)];
		});
		expect(diagramRows).toHaveLength(2);
		expect(zones).toEqual([]);
		for (const event of diagramRows) expect(session.component.handleMouse?.(event)).toBeUndefined();
	});

	it("hits the real bottom border when a left-column arrow shares its row", () => {
		const options = Array.from({ length: 30 }, (_, i) => ({
			label: `日本 ▼ option ${i}`,
			description: "日本 ▼ description",
			...(i === 0 ? { preview: LONG_PREVIEW } : {}),
		}));
		const { session } = makeSession({ params: { questions: [{ ...params.questions[0]!, options }] } });
		const { lines, zones } = frame(session);
		const down = zones.find((zone) => zone.direction === "down")!;
		const line = lines[down.row]!;
		const leftArrow = line.indexOf("▼");
		expect(leftArrow).toBeGreaterThanOrEqual(0);
		const leftColumn = visibleWidth(line.slice(0, leftArrow));
		expect(leftColumn).toBeLessThan(down.colStart);
		expect(session.component.handleMouse?.(click(leftColumn, down.row))).toBeUndefined();
		expect(session.component.handleMouse?.(click(down.colStart, down.row))).toEqual({ handled: true });
		expect(frame(session).lines.join("\n")).not.toContain("Preview line 1 of sixty");
	});

	it("scrolls up on the first click after widening a wrapped preview already at the bottom", () => {
		const preview = Array.from({ length: 35 }, (_, i) => `Line-${i + 1} ${"wrapping words ".repeat(10)}`).join("\n");
		const { session, terminal } = makeSession({ columns: 55, params: questionWithPreview(preview) });
		let narrow = frame(session, terminal.columns);
		for (let i = 0; i < 350; i++) {
			const down = narrow.zones.find((zone) => zone.direction === "down");
			if (!down) break;
			expect(session.component.handleMouse?.(click(down.colStart, down.row))).toEqual({ handled: true });
			narrow = frame(session, terminal.columns);
		}
		expect(narrow.zones.map((zone) => zone.direction)).toEqual(["up"]);
		terminal.columns = 220;
		const widened = frame(session, terminal.columns);
		expect(widened.lines.join("\n")).toContain("Line-35");
		expect(widened.zones.map((zone) => zone.direction)).toEqual(["up"]);
		const up = widened.zones[0]!;
		expect(session.component.handleMouse?.(click(up.colEnd, up.row))).toEqual({ handled: true });
		const moved = frame(session, terminal.columns);
		expect(moved.lines).not.toEqual(widened.lines);
		const down = moved.zones.find((zone) => zone.direction === "down")!;
		expect(session.component.handleMouse?.(click(down.colEnd, down.row))).toEqual({ handled: true });
		expect(frame(session, terminal.columns).lines).toEqual(widened.lines);
	});

	it.each(["mouse", "keyboard"] as const)("reaches beyond 1000 measured rows with %s paging", (input) => {
		const lastRow = 1045;
		const preview = Array.from({ length: lastRow }, (_, i) => `Long preview row ${i + 1}!`).join("\n");
		const { session } = makeSession({ params: questionWithPreview(preview) });
		let current = frame(session);
		const down = current.zones.find((zone) => zone.direction === "down")!;
		// Repeated input before repaint must accumulate and clamp, even beyond 1000 rows.
		for (let i = 0; i < lastRow; i++) {
			if (input === "mouse") session.component.handleMouse?.(click(down.colEnd, down.row));
			else session.dispatch("\x1bj");
		}
		current = frame(session);
		expect(current.lines.join("\n")).toContain("Long preview row 1045!");
		expect(current.zones.map((zone) => zone.direction)).toEqual(["up"]);
		const up = current.zones[0]!;
		if (input === "mouse") session.component.handleMouse?.(click(up.colEnd, up.row));
		else session.dispatch("\x1bk");
		const scrolledUp = frame(session).lines.join("\n");
		expect(scrolledUp).not.toContain("Long preview row 1045!");
		expect(scrolledUp).toContain("Long preview row 1044!");
	});

	it("gives an existing down override priority over the new up default, leaving up clickable", () => {
		const config = { previewScrollDownKey: " Alt+K " };
		const { session } = makeSession(resolvePreviewScrollKeys(config));
		const before = frame(session);
		expect(before.lines.join("\n")).toContain("click or Alt+K");
		session.dispatch("\x1bk");
		const after = frame(session);
		const up = after.zones.find(z => z.direction === "up");
		expect(up).toBeDefined();
		expect(after.lines[up!.row]).not.toContain("click or");
		session.component.handleMouse?.(click(up!.colStart, up!.row));
		expect(frame(session).lines).toEqual(before.lines);
	});

	it("omits disabled key names but keeps both click controls active", () => {
		const { session } = makeSession({ previewScrollUpKey: "off", previewScrollDownKey: "off" });
		const top = frame(session);
		const down = top.zones.find((zone) => zone.direction === "down")!;
		expect(top.lines[down.row]).toContain("· click ");
		expect(top.lines[down.row]).not.toMatch(/click or|Off/);
		session.dispatch("\x1bj");
		expect(frame(session).lines).toEqual(top.lines);
		expect(session.component.handleMouse?.(click(down.colStart, down.row))).toEqual({ handled: true });
		const scrolled = frame(session);
		const up = scrolled.zones.find((zone) => zone.direction === "up")!;
		expect(scrolled.lines[up.row]).toContain("· click ");
		expect(scrolled.lines[up.row]).not.toMatch(/click or|Off/);
		session.dispatch("\x1bk");
		expect(frame(session).lines).toEqual(scrolled.lines);
		expect(session.component.handleMouse?.(click(up.colStart, up.row))).toEqual({ handled: true });
		expect(frame(session).lines).toEqual(top.lines);
	});
});
