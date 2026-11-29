import {
	convertToLlm,
	SessionManager,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

/** Freeze the active ancestry, including completed results in the current tool batch. */
export function captureAuditAnchor(parent: ExtensionContext["sessionManager"]) {
	return {
		cwd: parent.getCwd(),
		parentSession: parent.getSessionFile(),
		entries: structuredClone(parent.getBranch()),
	};
}

/** A fresh native session id per attempt; private history never needs to touch disk. */
export function createPrivateFork(
	snapshot: ReturnType<typeof captureAuditAnchor>,
) {
	return SessionManager.inMemory(
		snapshot.cwd,
		{ parentSession: snapshot.parentSession },
		structuredClone(snapshot.entries),
	);
}

export function reviewMessages(child: SessionManager, blockImages: boolean) {
	// System instructions are supplied by getSystemPrompt(). Retaining persisted tool-loadout
	// messages would expose parent tools outside the child's private declarations. Providers
	// already close unmatched tool calls on replay; never truncate the branch to repair one.
	const messages = convertToLlm(child.buildSessionContext().messages).filter(
		(m) => m.role !== "system",
	);
	if (!blockImages) return messages;
	return messages.map((m) => {
		if (
			(m.role !== "user" && m.role !== "toolResult") ||
			!Array.isArray(m.content)
		)
			return m;
		return {
			...m,
			content: m.content.map((c) =>
				c.type === "image"
					? { type: "text" as const, text: "Image reading is disabled." }
					: c,
			),
		};
	});
}
