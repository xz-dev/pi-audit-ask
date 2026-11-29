import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	registerAskUserQuestionTool,
	type ReviewAsk,
} from "../ask-user-question.ts";

// Presentation and transport regression tests start with an approved questionnaire.
// Production registration never uses this fixture.
export const keepAll: ReviewAsk = async ({ questions }) => ({
	status: "reviewed",
	outcome: {
		schemaVersion: 1,
		dispositions: questions.map((_, i) => ({
			questionId: `q${i + 1}`,
			action: "keep",
			basis: "fixture",
		})),
	},
});
export const registerReviewedAsk = (pi: ExtensionAPI) =>
	registerAskUserQuestionTool(pi, keepAll);
