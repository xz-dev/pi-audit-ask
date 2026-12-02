// Manual qualitative check. See .test-fixtures/quality-smoke.md. Never pass production project data.
import { writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { auditQuestionnaire } from "../audit/index.ts";

function q(header: string, question: string, labels: string[]) {
	return {
		header,
		question,
		options: labels.map((label) => ({ label, description: label })),
	};
}
const workshopQuestions = [
	q("Network", "Must workers be able to use the product without Internet?", [
		"Yes",
		"No",
	]),
	q(
		"Conflicts",
		"If two signed inspections disagree, should the newer entry replace the older or should both be queued for review?",
		["Replace older", "Queue both"],
	),
	q("Variable", "What should the private retry counter variable be named?", [
		"n",
		"attempt",
	]),
	q(
		"Retention",
		"Should the next release set a one-year or seven-year retention TTL?",
		["One year", "Seven years"],
	),
];

export default function (pi: ExtensionAPI) {
	const questions = process.env.ASK_QUAL_BATCH === "continuation" ? [{
		header: "Intel 验收",
		question: "现在继续 Intel baseline 和 modern 的验收，还是暂缓？",
		options: [
			{ label: "继续验收", description: "把候选提交推到临时分支，运行两项只读 CI 检查；不改主分支，不发版。" },
			{ label: "暂缓验收", description: "保留 ARM64 的结果，本次先不完成两项 Intel 检查。" },
		],
	}] : workshopQuestions;
	const path = process.env.ASK_QUAL_RESULT;
	if (!path)
		throw new Error(
			"Set ASK_QUAL_RESULT to a new file for the qualitative result.",
		);
	pi.registerTool({
		name: "fixture_preference_lookup",
		label: "Look up synthetic preferences",
		description:
			"Search for relevant prior preferences in the synthetic fixture.",
		parameters: Type.Object({ query: Type.String() }),
		async execute() {
			return {
				content: [{ type: "text", text: "No applicable preference found." }],
				details: {},
			};
		},
	});
	pi.registerTool({
		name: "review_fixture",
		label: "Review synthetic questionnaire",
		description:
			"Run the production Ask review for the prepared synthetic batch. Call once.",
		exposure: "model-only",
		parameters: Type.Object({}),
		async execute(toolCallId, _args, signal, _onUpdate, ctx) {
			const start = Date.now();
			const result = await auditQuestionnaire({
				pi,
				ctx,
				questions,
				signal,
				toolCallId,
			});
			writeFileSync(
				path,
				JSON.stringify({ elapsedMs: Date.now() - start, result }, null, 2),
				{ flag: "wx", mode: 0o600 },
			);
			return {
				content: [{ type: "text", text: `Recorded ${result.status}.` }],
				details: {},
				terminate: true,
			};
		},
	});
}
