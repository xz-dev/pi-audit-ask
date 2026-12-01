import type { TUI } from "@earendil-works/pi-tui";
import { expect, it, vi } from "vitest";
import { watchQuestionFrame } from "./question-frame.ts";

const begin = "\x1b[?2026h";
const end = "\x1b[?2026l";

it("requires a nonblank question in a completed frame and forwards even split writes unchanged", async () => {
	const chunks: string[] = [];
	const write = (chunk: string) => chunks.push(chunk);
	const terminal = { write };
	const onFrame = vi.fn(() => {
		expect(chunks.join("")).toBe(`${begin} \x1b[1m \x1b[0m${end}${begin} Question?${end}${begin} Question?\r\n Alpha${end}`);
		return true;
	});
	const watch = watchQuestionFrame({ terminal, getFocusedComponent: () => null } as unknown as TUI, onFrame)!;
	terminal.write(`${begin}${watch.mark(" \x1b[1m \x1b[0m", "q")}${end}`);
	terminal.write(`${begin}${watch.mark(" Question?", "q")}${end}`);
	await Promise.resolve();
	expect(onFrame).not.toHaveBeenCalled();
	for (const char of `${begin}${watch.mark(" Question?", "q")}\r\n${watch.mark(" Alpha", "a")}${end.slice(0, -1)}`) terminal.write(char);
	await Promise.resolve();
	expect(onFrame).not.toHaveBeenCalled();
	terminal.write(end.slice(-1));
	await Promise.resolve();
	expect(onFrame).toHaveBeenCalledOnce();
	watch.stop();
	expect(terminal.write).toBe(write);
});

it("does not notify a closed mount, including a queued callback from the last write", async () => {
	const terminal = { write: vi.fn() };
	const onFrame = vi.fn(() => true);
	const watch = watchQuestionFrame({ terminal, getFocusedComponent: () => null } as unknown as TUI, onFrame)!;
	terminal.write(begin + watch.mark("Question?", "q") + "\r\n" + watch.mark("Alpha", "a") + end);
	watch.stop();
	await Promise.resolve();
	expect(onFrame).not.toHaveBeenCalled();
});
