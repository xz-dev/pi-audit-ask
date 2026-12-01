import type { InquiryRejection } from "pi-extension-utils/private-inquiry-feedback";
import type { QuestionData } from "../tool/types.ts";

/** Stable batch-local question id. Ids are positional within one audited batch, never durable. */
export function auditQuestionId(index: number): string {
	return `q${index + 1}`;
}

export const AUDIT_DISPOSITION_ACTIONS = [
	"keep",
	"keep_with_explanation",
	"resolved",
	"delegate",
] as const;
export type AuditDispositionAction = (typeof AUDIT_DISPOSITION_ACTIONS)[number];

export interface AuditQuestionDisposition {
	questionId: string;
	action: AuditDispositionAction;
	/** Short grounded reason for the disposition, distinguishing current-context answers from preferences. */
	basis: string;
	/** User-facing missing background supplied only when action is `keep_with_explanation`. */
	explanation?: string;
}

export interface ValidatedAuditOutcome {
	schemaVersion: 1;
	dispositions: AuditQuestionDisposition[];
}

export type AuditOutcomeValidation =
	| { ok: true; outcome: ValidatedAuditOutcome }
	| { ok: false; error: string; rejection?: Extract<InquiryRejection, { kind: "schema" }> };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value.trim().length > 0;
}

const DISPOSITION_KEYS = new Set([
	"questionId",
	"action",
	"basis",
	"explanation",
]);

/**
 * Validate the private result function's payload against the original batch. This is the
 * publication gate: prose, partial coverage, unknown or repeated ids, and user-visible
 * explanations attached to the wrong action are all malformed rather than repairable evidence.
 */
export function validateAuditOutcome(
	value: unknown,
	questions: readonly QuestionData[],
): AuditOutcomeValidation {
	if (!isRecord(value))
		return { ok: false, error: "audit result must be an object" };
	if (value.schemaVersion !== 1)
		return { ok: false, error: "audit result schemaVersion must be 1", rejection: { kind: "schema", issue: "invalid", field: "schemaVersion" } };
	if (!Array.isArray(value.dispositions))
		return { ok: false, error: "audit result dispositions must be an array", rejection: { kind: "schema", issue: "invalid", field: "dispositions" } };

	const expectedIds = questions.map((_, index) => auditQuestionId(index));
	const expected = new Set(expectedIds);
	const seen = new Set<string>();
	const dispositions: AuditQuestionDisposition[] = [];

	for (const [index, raw] of value.dispositions.entries()) {
		if (!isRecord(raw))
			return { ok: false, error: `disposition ${index + 1} must be an object` };
		for (const key of Object.keys(raw)) {
			if (!DISPOSITION_KEYS.has(key))
				return {
					ok: false,
					error: `disposition ${index + 1} has unknown field "${key}"`,
				};
		}
		if (!nonEmptyString(raw.questionId))
			return {
				ok: false,
				error: `disposition ${index + 1} has an empty questionId`,
			};
		const questionId = raw.questionId.trim();
		if (!expected.has(questionId))
			return { ok: false, error: `unknown question id "${questionId}"` };
		if (seen.has(questionId))
			return { ok: false, error: `repeated question id "${questionId}"` };
		seen.add(questionId);
		if (
			!AUDIT_DISPOSITION_ACTIONS.includes(raw.action as AuditDispositionAction)
		) {
			return {
				ok: false,
				error: `disposition for "${questionId}" has an unknown action`,
				rejection: { kind: "schema", issue: "invalid", item: questionId, field: "action" },
			};
		}
		if (!nonEmptyString(raw.basis))
			return {
				ok: false,
				error: `disposition for "${questionId}" needs a non-empty basis`,
				rejection: { kind: "schema", issue: "missing", item: questionId, field: "basis" },
			};
		const action = raw.action as AuditDispositionAction;
		const hasExplanation = raw.explanation !== undefined;
		if (
			action === "keep_with_explanation" &&
			!nonEmptyString(raw.explanation)
		) {
			return {
				ok: false,
				error: `disposition for "${questionId}" needs a non-empty explanation`,
				rejection: { kind: "schema", issue: "missing", item: questionId, field: "explanation" },
			};
		}
		if (action !== "keep_with_explanation" && hasExplanation) {
			return {
				ok: false,
				error: `explanation is only valid with keep_with_explanation for "${questionId}"`,
			};
		}
		dispositions.push({
			questionId,
			action,
			basis: raw.basis.trim(),
			...(action === "keep_with_explanation"
				? { explanation: (raw.explanation as string).trim() }
				: {}),
		});
	}

	const missing = expectedIds.filter((id) => !seen.has(id));
	if (missing.length > 0)
		return {
			ok: false,
			error: `missing disposition for ${missing.join(", ")}`,
			rejection: { kind: "schema", issue: "missing", item: missing[0], field: "disposition" },
		};
	return { ok: true, outcome: { schemaVersion: 1, dispositions } };
}

export interface RetainedAuditQuestion {
	questionId: string;
	originalIndex: number;
	explanation?: string;
}

/** Project a validated outcome to the publishable original questions plus their original-position mapping. */
export function retainedQuestionsForOutcome(
	outcome: ValidatedAuditOutcome,
	questions: readonly QuestionData[],
): { questions: QuestionData[]; questionMap: RetainedAuditQuestion[] } {
	const byId = new Map(
		outcome.dispositions.map((disposition) => [
			disposition.questionId,
			disposition,
		]),
	);
	const retained: QuestionData[] = [];
	const questionMap: RetainedAuditQuestion[] = [];
	questions.forEach((question, originalIndex) => {
		const questionId = auditQuestionId(originalIndex);
		const disposition = byId.get(questionId);
		if (
			!disposition ||
			(disposition.action !== "keep" &&
				disposition.action !== "keep_with_explanation")
		)
			return;
		retained.push(question);
		questionMap.push({
			questionId,
			originalIndex,
			...(disposition.action === "keep_with_explanation"
				? { explanation: disposition.explanation }
				: {}),
		});
	});
	return { questions: retained, questionMap };
}
