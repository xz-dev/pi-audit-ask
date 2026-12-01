import { randomUUID } from "node:crypto";
import { stripTerminalSequences, type TUI, type TuiMainScreen } from "@earendil-works/pi-tui";

const TAG = "\x1b_pi-ask-frame:";
const END_TAG = "\x1b\\";
const BEGIN_FRAME = "\x1b[?2026h";
const END_FRAME = "\x1b[?2026l";
const controls = /\x1b(?:\[\?2026[hl]|_pi-ask-frame:[a-f0-9-]{36}[qa][0-9a-z]{4}\x1b\\)/g;
export type MarkAskFrameRow = (line: string, kind: "q" | "a") => string;
type FrameObserver = { listeners: Map<string, () => void>; releaseWhenIdle: () => void };
const observers = new WeakMap<TUI["terminal"], FrameObserver>();

/** A regular-screen renderer may split a frame, even inside a control sequence. */
function incompleteControlAt(data: string): number {
	const tag = data.lastIndexOf(TAG);
	if (tag !== -1 && data.length - tag < TAG.length + 41 + END_TAG.length &&
		!data.includes(END_TAG, tag + TAG.length)) return tag;
	for (let i = data.lastIndexOf("\x1b"); i >= Math.max(0, data.length - TAG.length) && i !== -1; i--) {
		if (data[i] !== "\x1b") continue;
		const tail = data.slice(i);
		if ([TAG, BEGIN_FRAME, END_FRAME].some(control => control.length > tail.length && control.startsWith(tail))) return i;
	}
	return data.length;
}

/** Strip our positional markers at the terminal boundary; only a committed frame is evidence of display. */
function observeFrames(terminal: TUI["terminal"]): FrameObserver {
	const existing = observers.get(terminal);
	if (existing) return existing;
	const listeners = new Map<string, () => void>();
	const write = terminal.write;
	let trailing = "";
	let frame: Map<string, number> | undefined;
	function releaseWhenIdle() {
		if (listeners.size || frame || trailing || terminal.write !== observedWrite) return;
		terminal.write = write;
		observers.delete(terminal);
	}
	function observedWrite(chunk: string) {
		const input = trailing + chunk;
		const split = incompleteControlAt(input);
		trailing = input.slice(split);
		const committed = new Set<string>();
		const output = input.slice(0, split).replace(controls, (control) => {
			if (control === BEGIN_FRAME) frame = new Map();
			else if (control === END_FRAME) {
				for (const [id, rows] of frame ?? []) if (rows === 3) committed.add(id);
				frame = undefined;
			} else {
				const id = control.slice(TAG.length, TAG.length + 36);
				const row = control[TAG.length + 36] === "q" ? 1 : 2;
				if (frame && listeners.has(id)) frame.set(id, (frame.get(id) ?? 0) | row);
				return "";
			}
			return control;
		});
		if (output) write.call(terminal, output);
		if (committed.size) queueMicrotask(() => {
			for (const id of committed) listeners.get(id)?.();
		});
		releaseWhenIdle();
	}
	terminal.write = observedWrite;
	const observer = { listeners, releaseWhenIdle };
	observers.set(terminal, observer);
	return observer;
}

function survivesViewport(tui: TUI, id: string): boolean {
	if (tui.mode !== "regular") return true;
	// The main-screen renderer also writes scrollback. Its snapshot is updated after the write returns.
	const regular = tui as TUI & Partial<Pick<TuiMainScreen, "captureRenderState">>;
	const committed = regular.captureRenderState?.();
	if (!committed || committed.previousHeight !== tui.terminal.rows) return false;
	const { previousLines, previousViewportTop, previousHeight } = committed;
	const visible = previousLines.slice(previousViewportTop, previousViewportTop + previousHeight);
	return visible.some(line => line.includes(`${TAG}${id}q`)) && visible.some(line => line.includes(`${TAG}${id}a`));
}

export function watchQuestionFrame(tui: TUI, onFrame: () => boolean) {
	if (typeof tui.terminal?.write !== "function" || typeof tui.getFocusedComponent !== "function") return undefined;
	const { listeners, releaseWhenIdle } = observeFrames(tui.terminal);
	const id = randomUUID();
	let shown = false;
	let revision = 0;
	listeners.set(id, () => { if (!shown && survivesViewport(tui, id)) shown = onFrame(); });
	const mark: MarkAskFrameRow = (line, kind) => {
		if (shown || !listeners.has(id) || !stripTerminalSequences(line).trim()) return line;
		// Until both rows survive one frame, make each tagged row eligible for Pi's differential repaint.
		const sequence = ((revision++) % 36 ** 4).toString(36).padStart(4, "0");
		// Text pads on the left; place the marker at the first text cell, not in the margin.
		return line.replace(/^( *)/, `$1${TAG}${id}${kind}${sequence}${END_TAG}`);
	};
	return {
		mark,
		stop() {
			listeners.delete(id);
			releaseWhenIdle();
		},
	};
}
