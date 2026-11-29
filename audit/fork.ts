import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type {
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";

type ReadonlySessionManager = ExtensionContext["sessionManager"];

type ReplayableMessage = {
	role?: string;
	stopReason?: string;
	toolCallId?: string;
	content?: readonly { type?: string; id?: string; toolCallId?: string }[];
};

function branchEntries(
	entries: readonly SessionEntry[],
	leafId: string | null,
): SessionEntry[] {
	const byId = new Map(entries.map((entry) => [entry.id, entry]));
	const reversed: SessionEntry[] = [];
	let current = leafId ? byId.get(leafId) : undefined;
	while (current) {
		reversed.push(current);
		current = current.parentId ? byId.get(current.parentId) : undefined;
	}
	return reversed.reverse();
}

/**
 * Latest persisted prefix that can be replayed without an open tool batch. During a live Ask
 * execution this normally selects the user entry before the in-flight assistant tool call; the
 * questionnaire itself is supplied by the private audit prompt instead.
 */
export function latestReplayableAnchor(
	entries: readonly SessionEntry[],
	leafId: string | null,
): string | undefined {
	const pending = new Set<string>();
	let anchor: string | undefined;
	for (const entry of branchEntries(entries, leafId)) {
		const message =
			entry.type === "message"
				? (entry.message as ReplayableMessage)
				: undefined;
		if (message?.role === "assistant" && message.stopReason === "toolUse") {
			for (const block of message.content ?? []) {
				if (block.type === "toolCall" && typeof block.id === "string")
					pending.add(block.id);
			}
		} else if (message?.role === "toolResult") {
			if (typeof message.toolCallId === "string")
				pending.delete(message.toolCallId);
			for (const block of message.content ?? []) {
				if (typeof block.toolCallId === "string")
					pending.delete(block.toolCallId);
			}
		}
		if (pending.size === 0) anchor = entry.id;
	}
	return anchor;
}

export class AuditForkSetupError extends Error {
	constructor(
		message: string,
		readonly reason:
			| "no-session-file"
			| "no-replayable-anchor"
			| "fork-unavailable",
	) {
		super(message);
		this.name = "AuditForkSetupError";
	}
}

export interface AuditFork {
	path: string;
	sessionManager: SessionManager;
	anchorId: string;
	parentSessionFile: string;
	dispose(): void;
}

/**
 * Create a distinct file-backed child containing the complete replayable ancestry at the frozen
 * anchor. The read-only parent manager is never mutated; a separate SessionManager performs the
 * public fork operation. In-memory/non-persisted parents fail closed as required by the audit spec.
 */
export function captureAuditAnchor(parent: ReadonlySessionManager) {
	const parentSessionFile = parent.getSessionFile();
	if (!parentSessionFile) {
		throw new AuditForkSetupError(
			"private audit requires a persisted parent session",
			"no-session-file",
		);
	}
	const entries = parent.getEntries() as SessionEntry[];
	const anchorId = latestReplayableAnchor(entries, parent.getLeafId());
	if (!anchorId) {
		throw new AuditForkSetupError(
			"parent session has no replayable entry to fork",
			"no-replayable-anchor",
		);
	}
	return { parentSessionFile, anchorId };
}

export function createPrivateFork({
	parentSessionFile,
	anchorId,
}: ReturnType<typeof captureAuditAnchor>): AuditFork {
	// Keep child JSONL out of the parent's session selector; only delete our own directory.
	const dir = mkdtempSync(join(tmpdir(), "pi-ask-review-"));
	const dispose = () => rmSync(dir, { recursive: true, force: true });
	try {
		const source = SessionManager.open(parentSessionFile, dir);
		const path = source.createBranchedSession(anchorId);
		if (!path)
			throw new AuditForkSetupError(
				"could not create private branch",
				"fork-unavailable",
			);
		return {
			path,
			sessionManager: source,
			anchorId,
			parentSessionFile,
			dispose,
		};
	} catch (error) {
		dispose();
		throw error;
	}
}
