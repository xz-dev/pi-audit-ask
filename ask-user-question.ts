import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { ReviewStep } from "./audit/index.ts";
import { retainedQuestionsForOutcome } from "./audit/result.ts";
import { isKeyRelease, isKeyRepeat, matchesKey, type OverlayHandle, type TUI } from "@earendil-works/pi-tui";
import { type OpenQuestionnaire, registerAnswerChannel } from "./answer-channel.ts";
import {
	COLLAPSE_KEY_OFF,
	formatKeySpecForDisplay,
	loadConfig,
	resolveCollapseKey,
	resolveNotesKey,
	resolvePreviewScrollKeys,
	validateGuidanceFields,
} from "./config.ts";
import {
	ASK_USER_BLOCKED_EVENT,
	ASK_USER_PROMPT_EVENT,
	type AskUserBlockedEventPayload,
	type AskUserPromptEventPayload,
} from "./events.ts";
// Static import is fine — rpc-fallback pulls only types + the i18n bridge,
// none of the ~560ms TUI render graph that QuestionnaireSession lazy-loads.
import {
	mustYieldInlineSlot,
	type Presentation,
	resolvePresentation,
	rowBudgetForHost,
	STACKED_OVERLAY_PRESENTATION,
	YIELD_TO_OVERLAY,
} from "./presentation.ts";
import { type DialogUI, hasDialogUI, runRpcQuestionnaire } from "./rpc-fallback.ts";
import { displayLabel, t } from "./state/i18n-bridge.ts";
import { sentinelsToAppend } from "./state/row-intent.ts";
import { normalizeQuestionParams, prepareQuestionArguments } from "./tool/normalize-params.ts";
import { attachPresentation, buildQuestionnaireResponse, buildToolResult } from "./tool/response-envelope.ts";
import {
	MAX_OPTIONS,
	MAX_QUESTIONS,
	MIN_OPTIONS,
	type QuestionData,
	type QuestionnaireError,
	type QuestionnaireResult,
	type QuestionParams,
	QuestionParamsSchema,
} from "./tool/types.ts";
import { validateQuestionnaire } from "./tool/validate-questionnaire.ts";
import type { WrappingSelectItem } from "./view/components/wrapping-select.ts";
import { watchQuestionFrame, type MarkAskFrameRow } from "./view/question-frame.ts";
import { renderAskCall, renderAskProgress, renderAskResult } from "./view/transcript.ts";

function emitAskUserPromptEvent(pi: ExtensionAPI, params: QuestionParams, toolCallId: string): void {
	const payload: AskUserPromptEventPayload = {
		toolCallId,
		questions: params.questions.map((q) => ({
			question: q.question,
			header: q.header,
			multiSelect: q.multiSelect ?? false,
			options: q.options.map((o) => ({
				label: o.label,
				description: o.description,
				hasPreview: typeof o.preview === "string" && o.preview.length > 0,
			})),
		})),
	};
	pi.events.emit(ASK_USER_PROMPT_EVENT, payload);
}

/**
 * Herdr's Pi integration marks the pane blocked only from this bus event, counting each
 * `active: true` until its `active: false`; it reads neither OSC 7501 nor the screen.
 */
const HERDR_BLOCKED_EVENT = "herdr:blocked";

/** The one status line terminals and Herdr show while a questionnaire waits: never question text. */
function blockedMessage(): string {
	return t("status.blocked", "Waiting for your answer");
}

function emitAskUserBlockedEvent(pi: ExtensionAPI, active: boolean, toolCallId: string): void {
	const payload: AskUserBlockedEventPayload = { active, toolCallId };
	pi.events.emit(ASK_USER_BLOCKED_EVENT, payload);
	pi.events.emit(HERDR_BLOCKED_EVENT, { active, label: active ? blockedMessage() : undefined });
}

/** Non-interactive host backstop (the reconciler normally strips the tool first). */
function rejectWithoutUi() {
	return buildToolResult(ERROR_NO_UI, { answers: [], cancelled: true, error: "no_ui", presentedQuestions: [] });
}

/** Sequential native-dialog walker for RPC hosts; the client does not acknowledge display. */
async function runRpcPath(pi: ExtensionAPI, ui: DialogUI, typed: QuestionParams, toolCallId: string) {
	emitAskUserBlockedEvent(pi, true, toolCallId);
	try {
		return buildQuestionnaireResponse(await runRpcQuestionnaire(ui, typed), typed);
	} finally {
		emitAskUserBlockedEvent(pi, false, toolCallId);
	}
}

/** Canonical tool name — single source of truth shared with the reconcile module. */
export const ASK_USER_QUESTION_TOOL_NAME = "ask_user_question";

const ERROR_NO_UI = "Error: UI not available (running in non-interactive mode)";

const ERROR_NO_CUSTOM_UI =
	"Error: this client cannot render the questionnaire (custom UI is unavailable, e.g. RPC/ACP hosts such as Zed or Paseo). The user never saw the questions — do NOT treat this as a decline. Ask the questions as plain chat text instead, without using this tool.";

const ERROR_SESSION_LOAD_FAILED =
	"Error: the questionnaire UI failed to load — the host's installed dependencies were likely replaced or removed on disk while Pi was running (e.g. a package-manager install touched the store). The user never saw the questions — do NOT treat this as a decline. Ask the questions as plain chat text instead, and tell the user that restoring this tool requires repairing the install if needed and restarting Pi.";

const ERROR_STALE_MODULE_CACHE =
	"Error: the questionnaire UI cannot load — the host's module cache went stale after an earlier failed load (typically dependencies replaced on disk mid-session). This is unrecoverable within the current Pi process. The user never saw the questions — do NOT treat this as a decline. Ask the questions as plain chat text instead, and tell the user to restart Pi to restore this tool.";

/** Standard terminal bell — same byte rpiv-warp exports as OSC_TERMINATOR. */
export const BEL = "\x07";

/**
 * Emit one portable terminal attention signal without touching redirected output.
 * Writes to stdout rather than rpiv-warp's `/dev/tty` transport: the `isTTY` gate
 * both proves an interactive terminal owns the coming wait and keeps the byte out
 * of piped RPC transports (VS Code pendant, Zed) — a `/dev/tty` write would ring
 * even when the questionnaire renders in a remote host's own UI.
 */
function emitTerminalAttention(): void {
	try {
		if (process.stdout.isTTY) process.stdout.write(BEL);
	} catch {
		// Terminal attention is best effort; the questionnaire must still proceed.
	}
}

function emitQuestionShown(pi: ExtensionAPI, { questions }: QuestionParams): void {
	const values = Object.fromEntries(questions.map(({ question }, index) => {
		// The semantic-hook consumer accepts up to 4096 UTF-16 code units per value.
		const end = /[\uD800-\uDBFF]/.test(question.charAt(4094)) ? 4094 : 4095;
		return [`QUESTION_${index + 1}`, question.length <= 4096 ? question : `${question.slice(0, end)}…`];
	}));
	try {
		pi.events.emit("pi:semantic-hook:v1", Object.freeze({
			version: 1, name: "ask-user-question-shown", values: Object.freeze(values),
		}));
	} catch {
		// Delivery is best effort and must not interrupt the questionnaire.
	}
}

/** Delay before the background session-graph pre-warm; mirrors rpiv-workflow's /wf prewarm. */
export const PREWARM_DELAY_MS = 2000;

type SessionModule = typeof import("./state/questionnaire-session.ts");

type SessionRef = { current: import("./state/questionnaire-session.ts").QuestionnaireSession | null };
type OverlayHandleRef = { current: OverlayHandle | undefined };
/**
 * Pi's `custom()` options plus `blocked` (OSC 7501 program status): honoured inline on Pi 1.5.0+
 * and for overlays on 1.5.1+, ignored by older Pi, whose typings lack it.
 */
type CustomOptions = NonNullable<Parameters<ExtensionContext["ui"]["custom"]>[1]> & {
	blocked?: { kind: "question"; message: string };
};

type SessionLoad =
	| { ok: true; module: SessionModule }
	| { ok: false; error: Extract<QuestionnaireError, "session_load_failed" | "stale_module_cache">; message: string };

/**
 * Lazy-load the ~560ms QuestionnaireSession view/TUI render graph, guarding
 * the two failure shapes of issue #107. Pi's jiti loader registers a module in
 * its graph cache BEFORE evaluating the body and does not evict it when
 * evaluation throws (jiti 2.7.0), so one failed load — e.g. `pnpm install
 * --force` replacing the store entry mid-session — leaves every later import
 * of this specifier resolving to a namespace without the class. That state is
 * unrecoverable in-process (cache-busting specifiers fail jiti resolution);
 * both branches therefore return an LLM-facing envelope that names the restart
 * requirement instead of leaking a bare "not a constructor" TypeError.
 */
export async function loadQuestionnaireSession(): Promise<SessionLoad> {
	let mod: SessionModule;
	try {
		mod = await import("./state/questionnaire-session.ts");
	} catch (e) {
		const cause = e instanceof Error ? e.message : String(e);
		return { ok: false, error: "session_load_failed", message: `${ERROR_SESSION_LOAD_FAILED} (cause: ${cause})` };
	}
	if (typeof mod.QuestionnaireSession !== "function") {
		const keys = JSON.stringify(Object.keys(mod));
		return {
			ok: false,
			error: "stale_module_cache",
			message: `${ERROR_STALE_MODULE_CACHE} (resolved namespace keys: ${keys})`,
		};
	}
	return { ok: true, module: mod };
}

type AskNotice = (kind: "reopen" | "editor", text?: string) => void;

/**
 * Register the raw terminal listener that toggles collapse while the overlay is hidden.
 * Returns the remover, or undefined when the key is off / the host has no raw input hook —
 * callers derive `canReopenWhileHidden` from that.
 */
function registerCollapseKeyListener(
	ctx: ExtensionContext,
	collapseKey: string,
	sessionRef: SessionRef,
	overlayHandleRef: OverlayHandleRef,
	notice: AskNotice,
): (() => void) | undefined {
	if (collapseKey === COLLAPSE_KEY_OFF || typeof ctx.ui.onTerminalInput !== "function") return undefined;
	return ctx.ui.onTerminalInput((data) => {
		const handle = overlayHandleRef.current;
		if (!handle) return undefined;
		// Only act while the questionnaire is hidden (its handleInput is
		// unreachable) or actually focused. When some other overlay is on
		// top (e.g. `/btw`), leave the keystroke to that overlay instead of
		// toggling the questionnaire from underneath it.
		if (!handle.isHidden() && !handle.isFocused()) return undefined;
		if (!matchesKey(data, collapseKey as Parameters<typeof matchesKey>[1])) return undefined;
		// Kitty-protocol terminals report press, repeat, and release separately.
		// Toggle only on the initial press so a tap does not immediately reopen
		// the overlay and a held key does not toggle it repeatedly.
		if (isKeyRelease(data) || isKeyRepeat(data)) return { consume: true };
		sessionRef.current?.toggleCollapsedExternal();
		notice("reopen", handle.isHidden()
			? t("status.reopen", "{key} to reopen the questionnaire").replace("{key}", formatKeySpecForDisplay(collapseKey))
			: undefined);
		return { consume: true };
	});
}

/**
 * Build the `ctx.ui.custom` component factory: constructs the session (capturing it in
 * `sessionRef`) and exposes its component. `editInput` keeps its two dynamic imports —
 * they must stay lazy per-invocation.
 */
function makeSessionFactory(config: {
	ctx: ExtensionContext;
	typed: QuestionParams;
	itemsByTab: WrappingSelectItem[][];
	collapseKey: string;
	notesKey: string;
	previewScrollUpKey: string;
	previewScrollDownKey: string;
	canReopenWhileHidden: boolean;
	presentation: Presentation;
	sessionRef: SessionRef;
	open: OpenQuestionnaire;
	Session: SessionModule["QuestionnaireSession"];
	onMount: (tui: TUI, component: import("./state/questionnaire-session.ts").QuestionnaireSessionComponent) => void;
	markFrameRow: MarkAskFrameRow;
	notice: AskNotice;
	explanations: readonly (string | undefined)[];
}) {
	const {
		ctx,
		typed,
		itemsByTab,
		collapseKey,
		notesKey,
		previewScrollUpKey,
		previewScrollDownKey,
		canReopenWhileHidden,
		presentation,
		sessionRef,
		open,
		Session,
	} = config;
	return (
		tui: TUI,
		theme: Theme,
		keybindings: import("./state/questionnaire-session.ts").QuestionnaireSessionConfig["keybindings"],
		done: (result: QuestionnaireResult) => void,
	): import("./state/questionnaire-session.ts").QuestionnaireSessionComponent => {
		// The factory runs at mount time — the first point the TUI is reachable — so this is
		// where an inline mount notices an overlay already on screen and gives the slot up.
		if (!presentation.overlay && mustYieldInlineSlot(tui)) {
			done(YIELD_TO_OVERLAY);
			return INERT_COMPONENT;
		}
		// Answered from outside before this mount (a host may mount late, e.g. a lane
		// console): close at once with that answer.
		if (open.settled) {
			done(open.settled);
			return INERT_COMPONENT;
		}
		open.attach(done);
		const session = new Session({
			tui,
			theme,
			params: typed,
			itemsByTab,
			// Through the first-answer-wins gate shared with inbound answers.
			done: (result) => open.settle(result),
			keybindings,
			editInput: async (value) => {
				try {
					const [{ SettingsManager }, { editWithExternalEditor }] = await Promise.all([
						import("@earendil-works/pi-coding-agent"),
						import("./state/external-editor.ts"),
					]);
					const editorCommand = SettingsManager.create(ctx.cwd, undefined, {
						projectTrusted: ctx.isProjectTrusted(),
					}).getExternalEditorCommand();
					if (!editorCommand) throw new Error("No external editor command is configured");
					const edited = await editWithExternalEditor(tui, editorCommand, value);
					config.notice("editor");
					return edited;
				} catch {
					config.notice("editor", t("editor.failed", "External editor failed"));
					return undefined;
				}
			},
			collapseKey,
			notesKey,
			previewScrollUpKey,
			previewScrollDownKey,
			canReopenWhileHidden,
			rowBudget: rowBudgetForHost(tui.terminal, presentation.rowBudget),
			markFrameRow: config.markFrameRow,
			explanations: config.explanations,
		});
		sessionRef.current = session;
		config.onMount(tui, session.component);
		return session.component;
	};
}

/** Stand-in returned by a mount that resolved before mounting (Pi discards it unmounted). */
const INERT_COMPONENT: import("./state/questionnaire-session.ts").QuestionnaireSessionComponent = {
	render: () => [],
	invalidate: () => {},
	handleInput: () => {},
};

/**
 * One `ctx.ui.custom` mount under `presentation`. The overlay additionally gets its handle
 * captured (so collapse can `setHidden()`) and a raw terminal listener for the collapse key,
 * which stays reachable while the overlay is hidden (pi-tui routes no input to a hidden
 * overlay's `component.handleInput`). Inline has no handle to hide and keeps focus while
 * collapsed, so it needs no listener.
 */
async function mountQuestionnaire(config: {
	ctx: ExtensionContext;
	typed: QuestionParams;
	itemsByTab: WrappingSelectItem[][];
	collapseKey: string;
	notesKey: string;
	previewScrollUpKey: string;
	previewScrollDownKey: string;
	presentation: Presentation;
	open: OpenQuestionnaire;
	Session: SessionModule["QuestionnaireSession"];
	onShown: () => void;
	notice: AskNotice;
	explanations: readonly (string | undefined)[];
}): Promise<QuestionnaireResult | undefined> {
	const { ctx, collapseKey, presentation } = config;
	const sessionRef: SessionRef = { current: null };
	const overlayHandleRef: OverlayHandleRef = { current: undefined };
	const removeOverlayInputListener = presentation.hideOnCollapse
		? registerCollapseKeyListener(ctx, collapseKey, sessionRef, overlayHandleRef, config.notice)
		: undefined;
	// Hiding the overlay is only reversible through the raw listener above, so the session
	// may emit `setHidden` only when it was actually registered; otherwise collapse falls
	// back to the visible one-line row.
	const canReopenWhileHidden = removeOverlayInputListener !== undefined;
	// Pi owns the OSC 7501 lifecycle. Resolved per mount so a /languages switch reaches the next questionnaire.
	const blocked = { kind: "question" as const, message: blockedMessage() };
	const options: CustomOptions = presentation.overlay
		? {
				overlay: true,
				blocked,
				overlayOptions: {
					anchor: "bottom-center",
					width: "100%",
					maxHeight: "100%",
					margin: { left: 0, right: 0, bottom: 0 },
				},
				onHandle: (handle) => {
					overlayHandleRef.current = handle;
					sessionRef.current?.setOverlayHandle(handle);
				},
			}
		: { overlay: false, blocked };
	let watch: ReturnType<typeof watchQuestionFrame>;
	let isFocused: (() => boolean) | undefined;
	let closed = false;
	try {
		return await ctx.ui.custom<QuestionnaireResult>(
			makeSessionFactory({
				...config, canReopenWhileHidden, sessionRef,
				onMount: (tui, component) => {
					if (closed) return;
					isFocused = () => tui.getFocusedComponent() === component;
					watch = watchQuestionFrame(tui, () => {
						if (closed || !isFocused?.() || config.open.settled) return false;
						config.onShown();
						return true;
					});
				},
				markFrameRow: (line, kind) => watch && isFocused?.() ? watch.mark(line, kind) : line,
			}),
			options,
		);
	} finally {
		closed = true;
		watch?.stop();
		removeOverlayInputListener?.();
	}
}

/**
 * A TUI questionnaire ALWAYS resolves a QuestionnaireResult (cancel included), so
 * `undefined` uniquely means "host cannot render", never "user declined". RPC builds
 * that predate ctx.mode land here: run the dialog walker when the host has the
 * primitives; otherwise tell the model the user never saw the questions.
 */
async function resolveUndefinedResult(ctx: ExtensionContext, typed: QuestionParams) {
	if (hasDialogUI(ctx.ui)) {
		return buildQuestionnaireResponse(await runRpcQuestionnaire(ctx.ui, typed), typed);
	}
	return buildToolResult(ERROR_NO_CUSTOM_UI, { answers: [], cancelled: true, error: "no_custom_ui" });
}

/**
 * The terminal dialog: inline in Pi's editor slot, or an overlay (see presentation.ts).
 * Each mount races `open.answeredEarly`, so an inbound answer accepted before any dialog
 * took it ends the call — a host that mounts later closes the dialog on sight (factory).
 */
async function runTuiPath(
	pi: ExtensionAPI, ctx: ExtensionContext, typed: QuestionParams, open: OpenQuestionnaire,
	signal: AbortSignal | undefined, explanations: readonly (string | undefined)[], onShown: () => void, notice: AskNotice,
) {
	const itemsByTab: WrappingSelectItem[][] = typed.questions.map((q) => buildItemsForQuestion(q));
	let presentation: Presentation | undefined;
	let shown = false;
	const cancel = () => { open.settle({ answers: [], cancelled: true }); };
	if (signal?.aborted) cancel();
	else signal?.addEventListener("abort", cancel, { once: true });

	// Bracketed from before the load: every prompt event is followed by exactly one
	// `{ active: false }` for its tool call, however the call ends — a remote mirror
	// dismisses on it.
	emitAskUserBlockedEvent(pi, true, open.toolCallId);
	try {
		// Lazy — QuestionnaireSession pulls the ~560ms view/TUI render graph;
		// load it only when the tool runs, not at extension registration.
		const sessionLoad = await loadQuestionnaireSession();
		// Answered during the load: the answer needs no dialog.
		if (open.settled) return buildQuestionnaireResponse(open.settled, typed);
		if (!sessionLoad.ok) {
			return buildToolResult(sessionLoad.message, { answers: [], cancelled: true, error: sessionLoad.error });
		}
		const { QuestionnaireSession } = sessionLoad.module;
		// Resolve the collapse/expand key spec from config. Default is `ctrl+]`; users
		// with non-US layouts (e.g. Latin American, where `]` is shifted) can override
		// via the `collapseKey` config field. `resolveCollapseKey` also accepts the
		// sentinel value `"off"` to disable the shortcut entirely.
		const config = loadConfig();
		const collapseKey = resolveCollapseKey(config);
		const notesKey = resolveNotesKey(config);
		const { previewScrollUpKey, previewScrollDownKey } = resolvePreviewScrollKeys(config);
		const mount = (p: Presentation) =>
			Promise.race([
				mountQuestionnaire({
					ctx,
					typed,
					itemsByTab,
					collapseKey,
					notesKey,
					previewScrollUpKey,
					previewScrollDownKey,
					presentation: p,
					open,
					Session: QuestionnaireSession,
					explanations,
					notice: (kind, text) => { if (!open.settled) notice(kind, text); },
					onShown: () => {
						if (shown || signal?.aborted || open.settled) return;
						shown = true;
						onShown();
						emitTerminalAttention();
						emitQuestionShown(pi, typed);
					},
				}),
				open.answeredEarly,
			]);

		// Pi's editor slot (#253); the overlay only while another questionnaire holds the slot,
		// or stacked when another overlay is already on screen (see below).
		presentation = resolvePresentation();
		let result = await mount(presentation);
		if (result === YIELD_TO_OVERLAY) {
			// Another overlay was on screen: stack on top of it instead (see mustYieldInlineSlot).
			presentation.release?.();
			presentation = STACKED_OVERLAY_PRESENTATION;
			result = await mount(presentation);
		}

		if (result === undefined) {
			// The RPC walker takes over; its prompts cannot be answered from outside.
			open.host = "rpc";
			return await resolveUndefinedResult(ctx, typed);
		}

		return buildQuestionnaireResponse(result, typed);
	} catch (error) {
		return { ...buildToolResult(error instanceof Error ? error.message : String(error), {
			answers: [], cancelled: true, error: "display_failed",
		}), isError: true };
	} finally {
		signal?.removeEventListener("abort", cancel);
		presentation?.release?.();
		emitAskUserBlockedEvent(pi, false, open.toolCallId);
	}
}

/**
 * Pre-warm the lazy session graph once startup settles (#107). A graph
 * evaluated while the paths Pi resolved at boot still exist stays in memory
 * for the process lifetime, so later on-disk dependency churn (e.g. `pnpm
 * install --force` replacing the store mid-session) can no longer poison
 * jiti's graph cache. Swallowed failure is safe: the first real call
 * re-imports and surfaces it through loadQuestionnaireSession's structured
 * envelope. unref keeps the timer from holding a non-TUI embedder's process
 * open.
 */
function prewarmSessionGraph(): void {
	const timer = setTimeout(() => void loadQuestionnaireSession().catch(() => undefined), PREWARM_DELAY_MS);
	timer.unref?.();
}

export function buildItemsForQuestion(question: QuestionData): WrappingSelectItem[] {
	const items: WrappingSelectItem[] = question.options.map((o) => ({
		kind: "option",
		label: o.label,
		description: o.description,
	}));
	for (const kind of sentinelsToAppend(question)) {
		items.push({ kind, label: displayLabel(kind) });
	}
	return items;
}

export const DEFAULT_PROMPT_SNIPPET = `Ask the user up to ${MAX_QUESTIONS} structured questions (${MIN_OPTIONS}-${MAX_OPTIONS} options each) when requirements are ambiguous`;
export const DEFAULT_PROMPT_GUIDELINES: string[] = [
	`Use ask_user_question whenever the user's request is underspecified and you cannot proceed without concrete decisions — you can ask up to ${MAX_QUESTIONS} questions per invocation.`,
	`Each question MUST have ${MIN_OPTIONS}-${MAX_OPTIONS} options. Every option requires a concise label (1-5 words) and a description explaining what the choice means or its trade-offs. The user can additionally type a custom answer via the automatically appended "Type something." row on every question, or press Esc to abandon the questionnaire. Do NOT author "Other" or "Type something." labels yourself — reserved labels are rejected at runtime.`,
	`Set multiSelect: true when multiple answers are valid. Provide an options[].preview markdown string when an option benefits from richer side-by-side context (mockups, code snippets, diagrams, configs) — single-select only. The "Type something." row is appended to every question; in preview mode it expands to the full pane width while typing so the custom answer is not cramped into the narrow options column. If you recommend a specific option, make that the first option and append "(Recommended)" to its label.`,
	"Do not stack multiple ask_user_question calls back-to-back — group all clarifying questions into one invocation.",
];

export const DEFAULT_TOOL_DESCRIPTION = `Ask the user one or more structured questions during execution. Use when you need to:
1. Gather user preferences or requirements
2. Clarify ambiguous instructions
3. Get decisions on implementation choices as you work
4. Offer choices to the user about what direction to take

Usage notes:
- Users can type a custom answer via the automatically appended "Type something." row on every question or press Esc to abandon the questionnaire. Do NOT author "Other" or "Type something." labels yourself — reserved labels are rejected at runtime.
- Use multiSelect: true when multiple answers are valid. The "Type something." row is available on every question, including when options carry a \`preview\`; in preview mode it expands to the full pane width while typing so the custom answer is not cramped into the narrow options column.
- If you recommend a specific option, make that the first option in the list and add "(Recommended)" at the end of the label.

Preview feature:
Use the optional \`preview\` field on options when presenting concrete artifacts that users need to visually compare:
- ASCII mockups of UI layouts or components
- Code snippets showing different implementations
- Diagram variations
- Configuration examples

Preview content is rendered as markdown in a monospace box. Multi-line text with newlines is supported. When any option has a preview, the UI switches to a side-by-side layout with a vertical option list on the left and preview on the right. Do not use previews for simple preference questions where labels and descriptions suffice. Note: previews are only supported for single-select questions (not multiSelect).`;

export type ReviewAsk = typeof import("./audit/index.ts").auditQuestionnaire;

function reviewProgress(phase: (label: string) => void, signal?: AbortSignal) {
	let timer: ReturnType<typeof setInterval> | undefined;
	let closed = false;
	const stop = () => {
		closed = true;
		clearInterval(timer);
		signal?.removeEventListener("abort", stop);
	};
	signal?.addEventListener("abort", stop, { once: true });
	return {
		stop,
		onAttempt(attempt: number) {
			if (closed || attempt === 1) return;
			clearInterval(timer);
			phase(t("status.retrying", "Retrying review ({attempt}/3)").replace("{attempt}", String(attempt)));
		},
		onStep({ attempt, attemptLimit, action, round, roundLimit }: ReviewStep) {
			if (closed) return;
			clearInterval(timer);
			const stage = action === "verdict" ? t("status.submission", "Submission") : t("status.investigation", "Investigation");
			const activity = action === "verdict" ? t("status.verdict", "Waiting for verdict")
				: action === "evidence" ? t("status.evidence", "Checking evidence") : t("status.model", "Waiting for model reply");
			const label = `${t("status.attempt", "Attempt")} ${attempt}/${attemptLimit} · ${stage} ${round}/${roundLimit} · ${activity}`;
			const start = performance.now();
			const tick = () => phase(`${label} · ${Math.round((performance.now() - start) / 1000)}s`);
			timer = setInterval(tick, 1000);
			timer.unref?.();
			tick();
		},
	};
}

async function reviewAsk(input: Parameters<ReviewAsk>[0]): ReturnType<ReviewAsk> {
	const { auditQuestionnaire } = await import("./audit/index.ts");
	return auditQuestionnaire(input);
}

export function registerAskUserQuestionTool(pi: ExtensionAPI, review: ReviewAsk = reviewAsk): void {
	const guidance = validateGuidanceFields(loadConfig().guidance);
	const answers = registerAnswerChannel(pi);
	pi.registerTool<typeof QuestionParamsSchema, QuestionnaireResult | undefined>({
		name: ASK_USER_QUESTION_TOOL_NAME,
		label: "Ask User Question",
		// Interactive: always a top-level call, never from a codemode script, so
		// codemode "only" keeps declaring it to the model (#310).
		exposure: "model-only",
		description: guidance.description ?? DEFAULT_TOOL_DESCRIPTION,
		promptSnippet: guidance.promptSnippet ?? DEFAULT_PROMPT_SNIPPET,
		promptGuidelines: guidance.promptGuidelines ?? DEFAULT_PROMPT_GUIDELINES,
		parameters: QuestionParamsSchema,
		// Undo double-encoded nested arguments before Pi validates them (#244).
		prepareArguments: prepareQuestionArguments,
		renderCall: (args, theme, context) => renderAskCall(args, theme, context?.state ?? {}),
		renderResult: (result, { expanded, isPartial }, theme, context) =>
			isPartial ? renderAskProgress(result, theme)
				: renderAskResult(result, context?.args, theme, { expanded, isError: context?.isError ?? false }, context?.state),

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			// Line-terminator normalization runs once here, ahead of validation, so
			// every downstream consumer — validator, TUI, RPC walker, envelope, prompt
			// event — sees the same clean text (#192).
			const typed = normalizeQuestionParams(params as unknown as QuestionParams);
			if (!ctx.hasUI) return rejectWithoutUi();

			const validation = validateQuestionnaire(typed);
			if (!validation.ok) {
				return buildToolResult(validation.message, {
					answers: [],
					cancelled: true,
					error: validation.error,
					presentedQuestions: [],
				});
			}

			const mode = (ctx as { mode?: string }).mode;
			const isRpc = mode === "rpc";
			let finished = false;
			let currentPhase = t("status.reviewing", "Reviewing questions");
			const notices = new Map<string, string>();
			const publish = () => {
				if (finished || signal?.aborted || isRpc) return;
				const content = [currentPhase, ...notices.values()].map(text => ({ type: "text" as const, text }));
				try { onUpdate?.({ content, details: undefined }); }
				catch { /* A status update must not interrupt Ask. */ }
			};
			const phase = (label: string) => { currentPhase = label; publish(); };
			const notice: AskNotice = (kind, text) => {
				if (notices.get(kind) === text) return;
				if (text === undefined) notices.delete(kind);
				else notices.set(kind, text);
				publish();
			};
			publish();
			try {
				const noPresentation = { answers: [], cancelled: true, presentedQuestions: [] };
				let decision: Awaited<ReturnType<ReviewAsk>>;
				const progress = !isRpc && onUpdate ? reviewProgress(phase, signal) : undefined;
				try {
					decision = signal?.aborted ? { status: "cancelled" } : await review({
						pi, ctx, questions: typed.questions, signal, toolCallId,
						onAttempt: progress?.onAttempt,
						// A host without a declared mode may still fall back to RPC dialogs.
						onStep: mode === "tui" ? progress?.onStep : undefined,
					});
				} catch {
					decision = { status: "failed", message: "Private review could not finish" };
				} finally {
					progress?.stop();
				}
				if (signal?.aborted || decision.status === "cancelled") return buildToolResult("Ask review cancelled before publication.", {
					...noPresentation, presentationOutcome: "cancelled_before_display",
				});
				if (decision.status === "failed") return { ...buildToolResult(`Ask review failed: ${decision.message}`, {
					...noPresentation, error: "audit_failed", presentationOutcome: "review_failed",
				}), isError: true };

				const { questions, questionMap } = retainedQuestionsForOutcome(decision.outcome, typed.questions);
				const displayed = { questions: questions.map((q, i) => {
					const explanation = questionMap[i].explanation;
					return explanation ? { ...q, question: `${explanation}\n\n${q.question}` } : q;
				}) };
				const rows = displayed.questions.map((q, i) => ({ originalIndex: questionMap[i].originalIndex, question: q.question }));
				const omitted = decision.outcome.dispositions.filter(d => d.action === "resolved" || d.action === "delegate");
				const auditNote = `Ask review (not user answers): ${JSON.stringify(omitted)}`;
				if (!rows.length) return buildToolResult(`No questions needed a user decision. ${auditNote}`, {
					answers: [], cancelled: false, presentedQuestions: [], audit: decision.outcome,
				});

				// Explicit RPC hosts skip the lazy TUI import; older hosts can fall back after custom().
				const viaRpc = isRpc && hasDialogUI(ctx.ui);
				phase(t("status.preparing", "Preparing questionnaire"));
				// A listener can answer immediately after receiving the audited prompt.
				const open = answers.open(toolCallId, displayed.questions, viaRpc ? "rpc" : "tui");
				try {
					emitAskUserPromptEvent(pi, displayed, toolCallId);
					let shown = false;
					const response = viaRpc
						? await runRpcPath(pi, ctx.ui, displayed, toolCallId)
						: await runTuiPath(pi, ctx, displayed, open, signal, questionMap.map(q => q.explanation), () => {
							shown = true;
							phase(blockedMessage());
						}, notice);
					let presentationOutcome: QuestionnaireResult["presentationOutcome"];
					if (response.details.error) presentationOutcome = "display_failed";
					else if (open.host === "tui" && response.details.cancelled && response.details.answers.length === 0) {
						presentationOutcome = shown ? "closed_unanswered" : "cancelled_before_display";
					}
					const result = attachPresentation(response, !shown && presentationOutcome ? [] : rows);
					return {
						...("isError" in response && response.isError ? { isError: true } : {}),
						content: omitted.length ? [...result.content, { type: "text" as const, text: auditNote }] : result.content,
						details: { ...result.details, audit: decision.outcome, ...(presentationOutcome && { presentationOutcome }) },
					};
				} finally {
					answers.close(open);
				}
			} finally {
				finished = true;
			}
		},
	});

	prewarmSessionGraph();
}

export { buildQuestionnaireResponse, buildToolResult };
