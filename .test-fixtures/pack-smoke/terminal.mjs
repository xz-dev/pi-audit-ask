// Observe the real Pi terminal stream and a separate notification consumer on the same PTY.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startFakeProvider } from "./fake-provider.mjs";

const baseline = process.argv.includes("--baseline");
const bellOnly = process.argv.includes("--bell-only");
const partial = process.argv.includes("--partial");
const scrollback = process.argv.includes("--scrollback");
const overlay = partial || process.argv.includes("--overlay");
const early = process.argv.includes("--early-answer");
const tiny = partial || scrollback || process.argv.includes("--tiny");
const checkStatus = process.argv.includes("--status");
const checkPreview = process.argv.includes("--preview");
const checkEditorFailure = process.argv.includes("--editor-failure");
const checkHistory = process.argv.includes("--history");
const checkReopen = process.argv.includes("--reopen");
const notify = process.env.ASK_SMOKE_NOTIFY;
const terminalMode = scrollback || process.argv.includes("--regular") ? "regular" : "fullscreen";
const standalonePi = join(homedir(), ".local/share/pi-bin/pi");
const pi = process.env.PI_BIN || (existsSync(standalonePi) ? standalonePi : "pi");
const dir = mkdtempSync("/var/tmp/ask-pty.");
const agent = join(dir, "agent");
const capture = join(dir, "terminal");
mkdirSync(agent);
writeFileSync(capture, "");
const sinks = [join(dir, "desktop.jsonl"), join(dir, "remote.jsonl")];
for (const sink of sinks) writeFileSync(sink, "");
if (notify) {
	const config = JSON.parse(readFileSync(new URL("../../docs/pi-notify-ask.example.json", import.meta.url), "utf8"));
	const binding = config.hooks["ask-user-question-shown"];
	// Run the documented formatter through real pi-notify, but replace the output backend with local files.
	const formatter = binding.actions[0];
	assert.ok(formatter.includes("notification.osc('Pi Question', body)"));
	binding.actions = sinks.map(sink => formatter.replace("notification.osc('Pi Question', body)",
		`process.getBuiltinModule('node:fs').appendFileSync(${JSON.stringify(sink)}, JSON.stringify(body) + '\\n')`));
	writeFileSync(join(agent, "pi-notify.json"), JSON.stringify(config));
}
const activeQuestion = "Choose a fixture release channel?";
const underlayQuestion = "Choose the underlay release channel?";
const suppressedQuestion = "Unpublished fixture candidate?";
const contextLine = "Affects fixture release consumers.";
const context = partial ? Array.from({ length: 10 }, (_, i) => `${contextLine} Detail ${i + 1}.`).join("\n") : contextLine;
const finalQuestion = scrollback ? activeQuestion : `${context}\n\n${activeQuestion}`;
const questions = [suppressedQuestion, activeQuestion].map((question, i) => ({
	header: i ? (scrollback ? "" : "Release") : "Internal",
	question,
	options: [{ label: "Alpha", description: "First channel", ...(checkPreview && i ? {
		preview: Array.from({ length: 60 }, (_, row) => `Preview fixture line ${row + 1}.`).join("\n"),
	} : {}) }, { label: "Beta", description: "Second channel" }, ...(scrollback && i ? [
		{ label: "Gamma", description: "Third channel" }, { label: "Delta", description: "Fourth channel" },
	] : [])],
}));
const call = (name, args, id, index = 0) => ({
	chunks: [{ tool_calls: [{ index, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }],
	finishReason: "tool_calls",
});
let reviewAttempts = 0;
const fixture = await startFakeProvider({
	responsePlan: ({ request, requestIndex }) => {
		if (request.body.tools?.some(t => t.function?.name === "submit_question_audit")) {
			if (checkStatus && ++reviewAttempts === 1) return { chunks: [{ content: "No structured verdict." }], delay: 650 };
			return { ...call("submit_question_audit", { schemaVersion: 1, dispositions: [
				{ questionId: "q1", action: "delegate", basis: "private-basis-marker" },
				scrollback ? { questionId: "q2", action: "keep", basis: "user decision" }
					: { questionId: "q2", action: "keep_with_explanation", basis: "user decision", explanation: context },
			] }, "verdict"), delay: 650 };
		}
		if (requestIndex !== 0) return { chunks: [{ content: "Fixture complete." }] };
		if (!checkReopen) return call("ask_user_question", { questions }, "ask");
		const underlay = [questions[0], { ...questions[1], question: underlayQuestion, header: "Underlay" }];
		return { chunks: [
			...call("ask_user_question", { questions: underlay }, "underlay").chunks,
			...call("ask_user_question", { questions }, "ask", 1).chunks,
		], finishReason: "tool_calls" };
	},
});
writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
	api: "openai-completions", baseUrl: fixture.baseUrl, apiKey: "local-only",
	models: [{ id: "probe", name: "probe", reasoning: false, input: ["text"], contextWindow: 65536, maxTokens: 2048 }],
} } }));
const observer = join(dir, "observe.ts");
writeFileSync(observer, `${checkReopen ? `import { registerAskUserQuestionTool } from ${JSON.stringify(resolve("ask-user-question.ts"))};` : ""}
export default function (pi) {
  // The parallel case isolates presentation from the private review provider.
  if (${checkReopen}) registerAskUserQuestionTool(pi, async ({toolCallId}) => {
    if (toolCallId === "ask") await new Promise(resolve => setTimeout(resolve, 650));
    return { status: "reviewed", outcome: { schemaVersion: 1, dispositions: [
      { questionId: "q1", action: "delegate", basis: "private-basis-marker" },
      { questionId: "q2", action: "keep_with_explanation", basis: "user decision", explanation: ${JSON.stringify(context)} },
    ] } };
  });
  const mark = (s) => process.stdout.write("\\x1b]777;fixture;" + s + "\\x1b\\\\");
  let dismiss;
  pi.on("tool_execution_start", (event, ctx) => {
    if (event.toolName !== "ask_user_question") return;
    if (${baseline}) mark("LEGACY-START");
    // Keep a footer row to exercise clipping after Ask stopped owning one.
    if (${scrollback}) ctx.ui.setStatus("fixture-scrollback", "Fixture footer");
    if (${overlay}) void ctx.ui.custom((_t, _theme, _k, done) => {
      dismiss = done;
      return { render: () => ["Fixture background overlay"], invalidate() {} };
    }, { overlay: true, overlayOptions: { anchor: "top-center", width: 25 } });
  });
  pi.events.on("rpiv:ask-user:prompt", ({ toolCallId }) => {
    if (${tiny}) mark("PUBLISHED");
    if (${early}) pi.events.emit("rpiv:ask-user:answer", {
      toolCallId, answers: [{ questionIndex: 0, optionIndexes: [0] }],
    });
  });
  pi.events.on("pi:semantic-hook:v1", (p) => {
    if (p.name === "ask-user-question-shown") mark("SHOWN:" + JSON.stringify(p.values));
  });
  pi.on("tool_execution_end", (event) => {
    if (event.toolName !== "ask_user_question") return;
    dismiss?.();
    mark("RESULT:" + JSON.stringify(event.result.details.answers));
  });
}`);

const tm = (...args) => execFileSync("tmux", ["-S", join(dir, "tmux"), "-f", "/dev/null", ...args], {
	encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
});
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
const raw = () => readFileSync(capture, "utf8");
const screen = () => tm("capture-pane", "-t", "ask", "-p");
async function phaseSnapshot(label) {
	const snapshot = await until(() => {
		const pane = screen();
		return pane.includes(label) && pane;
	}, label);
	return { label, snapshot };
}
function assertCardPhase({ label, snapshot }) {
	const lines = snapshot.split("\n").map(line => line.trim());
	assert.ok(!lines.some(line => line.includes(`Ask: ${label}`)), `Found ${label} in the shared footer:\n${snapshot}`);
	const title = lines.indexOf("Ask");
	assert.ok(title >= 0 && lines[title + 1]?.includes(label), `Expected ${label} below the Ask card title:\n${snapshot}`);
	assert.equal(lines.filter(line => line.includes(label)).length, 1, `Expected one visible ${label}`);
}
function clickPreview(direction) {
	const corner = direction === "▼" ? "└" : "┌";
	const lines = screen().split("\n");
	const row = lines.findIndex(line => line.includes(corner) && line.includes(direction) && line.includes("click"));
	assert.ok(row >= 0, `missing preview ${direction} target`);
	const col = lines[row].indexOf(corner) + 3;
	const bytes = Buffer.from(`\x1b[<0;${col};${row + 1}M\x1b[<0;${col};${row + 1}m`);
	tm("send-keys", "-t", "ask", "-H", ...Array.from(bytes, byte => byte.toString(16).padStart(2, "0")));
}
const stream = () => raw().replace(/\x1b\]([^\x07]*?)(?:\x07|\x1b\\)/g,
	(_match, s) => s.startsWith("777;fixture;") ? s.slice("777;fixture;".length) : "");
const until = async (check, label) => {
	const deadline = Date.now() + 18000;
	while (Date.now() < deadline) {
		const match = check();
		if (match) return match;
		await delay(50);
	}
	throw Error(`Missing ${label}:\n${screen().slice(-1800)}`);
};
let visibleFrameStart = 0;
try {
	// An update notice can scroll the Ask card out of the test viewport.
	const cmd = ["env", "PI_OFFLINE=1", `HOME=${dir}`, `PI_CODING_AGENT_DIR=${agent}`,
		...(checkEditorFailure ? [`VISUAL=${join(dir, "missing-editor")}`] : []), pi,
		...(checkHistory ? ["--session-dir", join(dir, "sessions")] : ["--no-session"]),
		"--no-extensions", "--no-skills", "--no-context-files", "--no-mcp",
		"--tui-mode", terminalMode, "--provider", "fixture", "--model", "probe",
		...(checkReopen ? [] : ["-e", resolve("index.ts")]), "-e", observer,
		...(notify ? ["-e", resolve(notify)] : [])];
	tm("new-session", "-d", "-s", "ask", "-x", "112", "-y", "32", "-c", dir, cmd.map(quote).join(" "));
	tm("pipe-pane", "-O", "-t", "ask", `cat >> ${quote(capture)}`);
	await until(() => /\[Extensions\]|trust this|trust folder|fixture\/probe/i.test(screen()), "Pi startup");
	if (/trust this|trust folder|do you trust/i.test(screen())) tm("send-keys", "-t", "ask", "Enter");
	if (tiny) tm("resize-window", "-t", "ask", "-x", "112", "-y", scrollback ? "12" : partial ? "8" : "6");
	tm("send-keys", "-t", "ask", "-l", "Run the release fixture.");
	tm("send-keys", "-t", "ask", "Enter");
	if (tiny) {
		await until(() => stream().includes("PUBLISHED"), "audited prompt publication");
		await delay(1200);
		const clipped = screen();
		if (partial) {
			const questionVisible = clipped.includes(activeQuestion);
			const optionVisible = /1\. Alpha/.test(clipped);
			assert.notEqual(questionVisible, optionVisible, `expected exactly one question/choice row:\n${clipped}`);
		} else {
			assert.ok(!clipped.includes(activeQuestion), `unexpected visible question:\n${clipped}`);
			if (scrollback) assert.ok(stream().includes(activeQuestion) && /1\. Alpha/.test(clipped),
				"the question must have been written to scrollback while a choice remains visible");
		}
		assert.ok(!/SHOWN:|\x07/.test(stream()), "do not alert while the question is absent from the viewport");
		visibleFrameStart = stream().length;
		tm("resize-window", "-t", "ask", "-x", "112", "-y", "32");
	}
	if (checkStatus) {
		for (const counters of ["Attempt 1/3 · Investigation 1/10", "Attempt 2/3 · Investigation 2/10"]) {
			const phase = await phaseSnapshot(`${counters} · Waiting for model reply`);
			assertCardPhase(phase);
			assert.match(phase.snapshot, /Waiting for model reply · \d+s/);
		}
	}
	if (!early) {
		await until(() => screen().includes(activeQuestion) && /1\. Alpha/.test(screen()), "answerable questionnaire");
		assert.ok(!screen().includes(suppressedQuestion));
		if (!scrollback) assert.ok(screen().includes(contextLine));
		const shown = `SHOWN:${JSON.stringify({ QUESTION_1: finalQuestion })}`;
		if (bellOnly) await until(() => stream().includes("\x07"), "bell after display");
		else if (!baseline) await until(() => stream().includes(shown), "display notification for the primary question");
		const output = stream();
		const start = output.indexOf("LEGACY-START");
		const frame = output.indexOf(activeQuestion, visibleFrameStart);
		const bell = checkReopen ? output.lastIndexOf("\x07") : output.indexOf("\x07", baseline ? start : 0);
		assert.ok(frame >= 0, "the question must be present in terminal output");
		if (baseline) {
			assert.ok(start >= 0 && start < bell && bell < frame, "legacy trigger and bell must both precede the questionnaire on baseline");
		} else {
			assert.ok(frame < bell, "the question frame must precede the bell");
			if (!bellOnly) {
				assert.ok(frame < output.indexOf(shown), "the question frame must precede the hook");
				if (checkStatus) assertCardPhase(await phaseSnapshot("Waiting for your answer"));
				if (notify) await until(() => sinks.every(sink => readFileSync(sink, "utf8").length > 0), "both migrated notification actions");
			}
			if (!checkPreview) {
				const beforeResize = raw().length;
				tm("resize-window", "-t", "ask", "-x", "114", "-y", "33");
				await until(() => raw().slice(beforeResize).includes(activeQuestion), "question redrawn after resize");
			}
		}
		if (checkPreview) {
			await until(() => screen().includes("Preview fixture line 1."), "initial preview");
			clickPreview("▼");
			await until(() => !screen().includes("Preview fixture line 1.") && screen().includes("Preview fixture line 2."), "preview scrolled down");
			clickPreview("▲");
			await until(() => screen().includes("Preview fixture line 1."), "preview scrolled back");
		}
		if (checkReopen) {
			const hint = "Ctrl+] to reopen the questionnaire";
			tm("send-keys", "-t", "ask", "-H", "1d");
			const { snapshot } = await phaseSnapshot(hint);
			const lines = snapshot.split("\n").map(line => line.trim());
			const hintLine = lines.indexOf(hint);
			assert.deepEqual(lines.slice(hintLine - 2, hintLine), ["Ask", "Waiting for your answer"]);
			assert.ok(!snapshot.includes("Ask: Waiting for your answer"));
			assert.equal(snapshot.split(hint).length, 2);
			assert.ok(snapshot.includes(underlayQuestion) && !snapshot.includes(activeQuestion));
			tm("send-keys", "-t", "ask", "-H", "1d");
			await until(() => screen().includes(activeQuestion) && !screen().includes(hint), "reopened questionnaire without old hint");
		}
		if (checkEditorFailure) {
			tm("send-keys", "-t", "ask", "Down", "Down", "Enter");
			tm("send-keys", "-t", "ask", "-l", "Draft");
			await until(() => screen().includes("Draft"), "inline draft");
			tm("send-keys", "-t", "ask", "C-g");
			const { snapshot } = await phaseSnapshot("External editor failed");
			assertCardPhase({ snapshot, label: "Waiting for your answer" });
			assert.match(snapshot, /^ *Waiting for your answer *\n *External editor failed *$/m);
			assert.equal(snapshot.match(/External editor failed/g)?.length, 1);
			assert.ok(snapshot.includes("Draft"), "external editor failure keeps the input draft");
			tm("send-keys", "-t", "ask", "-l", " kept");
		}
		tm("send-keys", "-t", "ask", "Enter");
		if (checkReopen) {
			await until(() => stream().includes("RESULT:") && screen().includes(underlayQuestion), "underlay after answering overlay");
			tm("send-keys", "-t", "ask", "Enter");
		}
	}
	const expectedCalls = checkReopen ? 2 : 1;
	await until(() => (stream().match(/RESULT:/g) ?? []).length === expectedCalls, "Ask result");
	assert.match(stream(), checkEditorFailure
		? /RESULT:\[\{"questionIndex":1,"question":.*?"answer":"Draft kept"/
		: /RESULT:\[\{"questionIndex":1,"question":.*?"answer":"Alpha"/);
	if (!baseline) {
		if (!bellOnly) assert.equal((stream().match(/SHOWN:/g) ?? []).length, early ? 0 : expectedCalls);
		assert.equal((stream().match(/\x07/g) ?? []).length, early ? 0 : expectedCalls);
	}
	if (notify) for (const sink of sinks) {
		assert.equal(readFileSync(sink, "utf8"), early ? "" : `${JSON.stringify(finalQuestion)}\n`);
	}
	if (checkHistory) {
		const answer = checkEditorFailure ? '"Draft kept"' : "Alpha";
		const verifyReceipt = async () => {
			await until(() => screen().includes(`✓ ${answer}`), "final Ask receipt");
			assert.doesNotMatch(screen(), /Reviewing questions|Retrying review|Attempt \d+\/3|Preparing questionnaire|Waiting for your answer|to reopen the questionnaire|External editor failed/);
		};
		await verifyReceipt();
		tm("new-window", "-t", "ask", "-n", "reopened", "-c", dir, [...cmd, "--continue"].map(quote).join(" "));
		await verifyReceipt();
	}
	console.log(`Ask PTY ${baseline ? "baseline: early trigger and bell reproduced" : `${terminalMode}/${overlay || checkReopen ? "overlay" : "inline"}${early ? "/early-answer" : ""}${scrollback ? "/scrollback" : partial ? "/partial" : tiny ? "/tiny" : ""} passed`}`);
} finally {
	try { tm("kill-server"); } catch { /* no server remains */ }
	await fixture.close();
	rmSync(dir, { recursive: true, force: true });
}
