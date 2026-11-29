import { SessionManager } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import {
	captureAuditAnchor,
	createPrivateFork,
	reviewMessages,
} from "./fork.ts";

it("forks through the active leaf in memory, preserving completed sibling results and later user turns past orphaned calls", () => {
	const parent = SessionManager.inMemory();
	const call = (id: string) => ({
		type: "toolCall",
		id,
		name: id,
		arguments: {},
	});
	function batch(...ids: string[]) {
		parent.appendMessage({
			role: "assistant",
			stopReason: "toolUse",
			content: ids.map(call),
			timestamp: 1,
		} as Parameters<typeof parent.appendMessage>[0]);
	}
	parent.appendMessage({
		role: "user",
		content: "original task",
		timestamp: 0,
	});
	batch("interrupted");
	parent.appendMessage({
		role: "user",
		content: "latest requirement",
		timestamp: 2,
	});
	batch("lookup", "ask_user_question");
	parent.appendMessage({
		role: "toolResult",
		toolCallId: "lookup",
		toolName: "lookup",
		content: [{ type: "text", text: "completed sibling evidence" }],
		isError: false,
		timestamp: 3,
	});
	const snapshot = captureAuditAnchor(parent);
	const child = createPrivateFork(snapshot);
	expect(child.getSessionId()).not.toBe(parent.getSessionId());
	expect(child.getSessionFile()).toBeUndefined();
	const request = JSON.stringify(reviewMessages(child, false));
	expect(request).toContain("latest requirement");
	expect(request).toContain("completed sibling evidence");
	child.appendMessage({
		role: "user",
		content: "private review",
		timestamp: 4,
	});
	expect(JSON.stringify(parent.getEntries())).not.toContain("private review");
	expect(parent.getSessionFile()).toBeUndefined();
});

it("applies the effective image policy to both inherited user content and new nested tool results", () => {
	const parent = SessionManager.inMemory();
	const image = {
		type: "image" as const,
		mimeType: "image/png",
		data: "Ynl0ZXM=",
	};
	parent.appendMessage({ role: "user", content: [image], timestamp: 1 });
	const child = createPrivateFork(captureAuditAnchor(parent));
	child.appendMessage({
		role: "toolResult",
		toolCallId: "r",
		toolName: "lookup",
		content: [image],
		isError: false,
		timestamp: 2,
	});
	expect(JSON.stringify(reviewMessages(child, true))).not.toContain(image.data);
	expect(
		JSON.stringify(reviewMessages(child, true)).match(
			/Image reading is disabled\./g,
		),
	).toHaveLength(2);
	expect(
		JSON.stringify(reviewMessages(child, false)).match(/Ynl0ZXM=/g),
	).toHaveLength(2);
});
