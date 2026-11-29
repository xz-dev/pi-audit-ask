import { expect, it } from "vitest";
import {
	attachPresentation,
	buildQuestionnaireResponse,
} from "./response-envelope.ts";
import type { QuestionParams } from "./types.ts";

const shown: QuestionParams = {
	questions: ["Second?", "Reason. Third?"].map((question) => ({
		header: "Decision",
		question,
		options: [],
	})),
};
const rows = shown.questions.map(({ question }, i) => ({
	originalIndex: i + 1,
	question,
}));

it("keeps response text in visible order but returns answer and unanswered indexes in original order", () => {
	const displayed = buildQuestionnaireResponse(
		{
			answers: [
				{
					questionIndex: 0,
					question: "Second?",
					kind: "option",
					answer: "Yes",
				},
			],
			cancelled: false,
		},
		shown,
	);
	const result = attachPresentation(displayed, rows);
	expect(result.details.answers[0]).toMatchObject({
		questionIndex: 1,
		question: "Second?",
		answer: "Yes",
	});
	expect(result.details.unanswered).toEqual([2]);
	expect(result.details.presentedQuestions).toEqual(rows);
	expect(result.content).toEqual(displayed.content);
	expect(displayed.details.answers[0]?.questionIndex).toBe(0);
});

it("preserves partial answers, notes and the actual displayed questions on cancellation", () => {
	const result = attachPresentation(
		buildQuestionnaireResponse(
			{
				answers: [
					{
						questionIndex: 1,
						question: "Reason. Third?",
						kind: "custom",
						answer: "Later",
					},
				],
				cancelled: true,
				globalNote: "wait",
			},
			shown,
		),
		rows,
	);
	expect(result.details).toMatchObject({
		answers: [{ questionIndex: 2, answer: "Later" }],
		cancelled: true,
		globalNote: "wait",
		presentedQuestions: rows,
	});
});
