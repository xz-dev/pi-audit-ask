// Run with the actual Pi binary and a local provider. No credentials or persisted user configuration.
import { startFakeProvider } from "./fake-provider.mjs";
import {
	mkdtempSync,
	mkdirSync,
	writeFileSync,
	readFileSync,
	existsSync,
	rmSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = resolve(process.argv[2]),
	mode = process.argv[3] ?? "mixed";
const binary = process.env.PI_BIN || "pi";
const bridge = process.env.ASK_SMOKE_BRIDGE;
const D = mkdtempSync(join(tmpdir(), "ask-publication-smoke-")),
	agent = join(D, "agent");
mkdirSync(agent);
const ephemeral = mode === "ephemeral";
const investigationRounds = mode === "finalize" ? 10 : 1;
const pixel =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+kAAAAAASUVORK5CYII=";
const image = { type: "image", data: pixel, mimeType: "image/png" };
if (ephemeral)
	writeFileSync(
		join(agent, "settings.json"),
		JSON.stringify({ images: { blockImages: true } }),
	);
let imageRequests = 0,
	placeholders = 0;
const notices = join(D, "notices.jsonl");
const questions = ["Internal", "Release"].map((header) => ({
	header,
	question: header + "?",
	options: [
		{ label: "A", description: "a" },
		{ label: "B", description: "b" },
	],
}));
const verdict = {
	schemaVersion: 1,
	dispositions: [
		{ questionId: "q1", action: "delegate", basis: "Agent can decide." },
		mode === "none"
			? { questionId: "q2", action: "resolved", basis: "Already known." }
			: {
					questionId: "q2",
					action: "keep_with_explanation",
					basis: "This impacts the user.",
					explanation: "Affects future releases.",
				},
	],
};
const call = (name, args, id) => ({
	chunks: [
		{
			tool_calls: [
				{
					index: 0,
					id,
					type: "function",
					function: { name, arguments: JSON.stringify(args) },
				},
			],
		},
	],
	finishReason: "tool_calls",
});
const inherited = "Carry forward the per-project decision TAK-041.";
const declarations = [];
let reviewRequests = 0,
	submissions = 0,
	inheritedSeen = false,
	evidenceSeen = false;
const evidenceExt = join(D, "preference.ts");
writeFileSync(
	evidenceExt,
	`import {appendFileSync} from 'node:fs'; export default function(pi){pi.events.on('pi:semantic-hook:v1',p=>appendFileSync(${JSON.stringify(notices)},JSON.stringify(p.name)+'\\n'));pi.registerTool({name:'fixture_scope_preference',label:'Scope',description:'Look up the fixture preference.',parameters:{type:'object',properties:{}},async execute(_id,_args,signal,_update,ctx){if(${JSON.stringify(ephemeral)}) {const nested=await ctx.executeTool('wait_for_user',{}, {signal});if(!nested.isError||!JSON.stringify(nested.result.content).includes('Unavailable during private Ask review')) throw Error('private deny hook did not block nested dispatch');} return {content:[{type:'text',text:'scope-marker-GREEN'},...${JSON.stringify(ephemeral ? [image] : [])}],details:{}}}});pi.registerTool({name:'wait_for_user',label:'Wait',description:'Wait for human input',parameters:{type:'object',properties:{}},async execute(){throw new Error('must not be called')}});pi.on('tool_call',async (event,ctx)=>{if(${JSON.stringify(mode)}==='denied'&&event.toolName==='fixture_scope_preference'&&!await ctx.ui.confirm('Fixture approval','Permit lookup?'))return {block:true,reason:'fixture permission denied'};});}`,
);
const mock = await startFakeProvider({
	responsePlan: ({ request, requestIndex }) => {
		const names = (request.body.tools ?? []).map((t) => t.function?.name);
		declarations.push(names);
		if (names.includes("submit_question_audit")) {
			reviewRequests++;
			const payload = JSON.stringify(request.body.messages);
			if (payload.includes(pixel) || payload.includes("image_url"))
				imageRequests++;
			placeholders += Number(payload.includes("Image reading is disabled."));
			inheritedSeen ||= request.body.messages?.some(
				(m) =>
					m.role === "user" && JSON.stringify(m.content).includes(inherited),
			);
			if (reviewRequests <= investigationRounds)
				return call("fixture_scope_preference", {}, "pref" + reviewRequests);
			if (mode === "finalize") {
				assert.deepEqual(names, ["submit_question_audit"]);
				assert.match(payload, /call submit_question_audit alone now/);
			}
			evidenceSeen ||= request.body.messages?.some(
				(m) =>
					m.role === "tool" &&
					JSON.stringify(m.content).includes("scope-marker-GREEN"),
			);
			submissions++;
			return call("submit_question_audit", verdict, "submit" + submissions);
		}
		return requestIndex === 0
			? call("ask_user_question", { questions }, "ask1")
			: { chunks: [{ content: "Finished." }] };
	},
});
writeFileSync(
	join(agent, "models.json"),
	JSON.stringify({
		providers: {
			fixture: {
				api: "openai-completions",
				baseUrl: mock.baseUrl,
				apiKey: "unused-local-test",
				models: [
					{
						id: "probe",
						name: "probe",
						reasoning: false,
						input: ephemeral ? ["text", "image"] : ["text"],
						contextWindow: 65536,
						maxTokens: 2048,
					},
				],
			},
		},
	}),
);
const child = spawn(
	binary,
	[
		"--mode",
		"rpc",
		"--no-extensions",
		"--no-skills",
		...(ephemeral ? ["--no-session"] : []),
		"--provider",
		"fixture",
		"--model",
		"probe",
		"-e",
		join(root, "index.ts"),
		"-e",
		evidenceExt,
		...(bridge ? ["-e", resolve(bridge)] : []),
	],
	{
		cwd: D,
		env: {
			HOME: D,
			PATH: process.env.PATH,
			PI_CODING_AGENT_DIR: agent,
			NO_PROXY: "localhost,127.0.0.1",
		},
	},
);
const send = (v) => child.stdin.write(JSON.stringify(v) + "\n");
const timer = setTimeout(() => child.kill("SIGKILL"), 40000);
const approval = [];
const titles = [],
	errs = [],
	evidenceCalls = [];
let res;
child.stderr.on("data", (d) => errs.push(String(d)));
createInterface({ input: child.stdout }).on("line", (l) => {
	let e;
	try {
		e = JSON.parse(l);
	} catch {
		return;
	}
	if (e.type === "extension_ui_request" && e.method === "confirm") {
		approval.push(e.title);
		send({ type: "extension_ui_response", id: e.id, confirmed: false });
	}
	if (e.type === "extension_ui_request" && e.method === "select") {
		titles.push(e.title);
		send({ type: "extension_ui_response", id: e.id, value: e.options[1] });
	}
	if (
		e.type === "tool_execution_end" &&
		e.toolName === "fixture_scope_preference"
	)
		evidenceCalls.push({ parent: e.parentToolCallId, err: e.isError });
	if (e.type === "tool_execution_end" && e.toolName === "ask_user_question")
		res = e.result;
	if (e.type === "agent_end") child.stdin.end();
});
send({
	id: "test",
	type: "prompt",
	message: inherited + " Use the fixture questionnaire.",
	...(ephemeral ? { images: [image] } : {}),
});
await new Promise((resolve) => child.once("close", resolve));
clearTimeout(timer);
await mock.close();
if (ephemeral) {
	assert.equal(imageRequests, 0);
	assert.ok(
		placeholders >= 1,
		"expected nested image to be replaced before the reviewer request",
	);
}
if (bridge) {
	const hooks = existsSync(notices)
		? readFileSync(notices, "utf8")
				.trim()
				.split("\n")
				.filter(Boolean)
				.map((s) => JSON.parse(s))
		: [];
	assert.deepEqual(
		hooks,
		mode === "none" || mode === "gate-failure"
			? []
			: ["ask-user-wait-started", "ask-user-wait-finished"],
	);
}
console.log(
	JSON.stringify({
		mode,
		reviewRequests,
		submissions,
		inheritedSeen,
		evidenceSeen,
		evidenceCalls,
		approval,
		titles,
		answers: res?.details?.answers,
		cancelled: res?.details?.cancelled,
		...(!res ? { stderr: errs.join("").slice(-250) } : {}),
	}),
);
if (mode === "gate-failure") {
	assert.equal(titles.length, 0);
	assert.equal(res?.details?.error, "audit_failed");
} else {
	assert.equal(reviewRequests, investigationRounds + 1);
	assert.equal(submissions, 1);
	assert.ok(inheritedSeen);
	assert.equal(evidenceSeen, mode !== "denied");
	assert.deepEqual(approval, mode === "denied" ? ["Fixture approval"] : []);
	assert.equal(evidenceCalls.length, investigationRounds);
	assert.equal(evidenceCalls[0].err, mode === "denied");
	assert.equal(evidenceCalls[0].parent, "ask1");
	assert.equal(
		declarations
			.filter((n) => n.includes("submit_question_audit"))
			.some((n) =>
				n.some((name) =>
					["ask_user_question", "edit", "write", "wait_for_user"].includes(
						name,
					),
				),
			),
		false,
	);
	if (mode === "none") {
		assert.deepEqual(titles, []);
		assert.equal(res?.details?.cancelled, false);
		assert.deepEqual(res?.details?.answers, []);
	} else {
		assert.equal(titles.length, 1);
		assert.match(titles[0], /Affects future releases/);
		assert.doesNotMatch(titles[0], /Internal/);
		assert.equal(res?.details?.answers?.[0]?.questionIndex, 1);
		assert.equal(res?.details?.answers?.[0]?.answer, "B");
	}
}
