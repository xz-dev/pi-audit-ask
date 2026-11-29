import { Type } from "typebox";
import { writeFileSync } from "node:fs";
import {
	DEFAULT_AUDIT_POLICY_PROMPT,
	buildAuditPrompt,
} from "../audit/policy.ts";
import { validateAuditOutcome } from "../audit/result.ts";
const facts = `Synthetic project brief. I am a repair shop manager, not a database expert. Three workshop laptops must each keep working for a whole day with the router and all cloud services off. In our separate bicycle rental kiosk I let the attendant overwrite a conflicting return time; that kiosk was a one-person trial. Here two mechanics may independently edit the same signed safety inspection. I have not chosen what to do about conflicting inspections. Our technicians can change internal variable names any time. The compliance office has not yet decided how many years signed inspections must be kept. The next release would permanently purge records beyond the chosen retention period.`;
const q = (header, question, labels) => ({
	header,
	question,
	options: labels.map((label) => ({ label, description: label })),
});
const questions = [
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
export default function (pi) {
	pi.registerTool({
		name: "submit_question_audit",
		label: "Submit fixture verdict",
		description: "Return the private audit result.",
		parameters: Type.Object({
			schemaVersion: Type.Literal(1),
			dispositions: Type.Array(
				Type.Object({
					questionId: Type.String(),
					action: Type.Union(
						["keep", "keep_with_explanation", "resolved", "delegate"].map((s) =>
							Type.Literal(s),
						),
					),
					basis: Type.String(),
					explanation: Type.Optional(Type.String()),
				}),
			),
		}),
		async execute(_id, args) {
			const v = validateAuditOutcome(args, questions);
			if (!v.ok) throw new Error(v.error);
			writeFileSync(
				process.env.ASK_QUAL_RESULT,
				JSON.stringify(v.outcome, null, 2),
			);
			return {
				content: [{ type: "text", text: "Recorded." }],
				details: {},
				terminate: true,
			};
		},
	});
	pi.on("before_agent_start", (ev) => ({
		systemPrompt:
			ev.systemPrompt +
			"\n" +
			facts +
			"\n" +
			buildAuditPrompt(questions, DEFAULT_AUDIT_POLICY_PROMPT),
	}));
}
