import type { Theme } from '@earendil-works/pi-coding-agent';
import { createMockPi, makeTheme } from '@juicesharp/rpiv-test-utils';
import { expect, it } from 'vitest';
import { registerAskUserQuestionTool } from '../ask-user-question.ts';
import { buildQuestionnaireResponse } from '../tool/response-envelope.ts';

const args = { questions: ['Private', 'Public'].map(header => ({ header, question: header + '?' })) };
const theme = makeTheme() as unknown as Theme;
const answer = { questionIndex: 1, question: 'Public?', kind: 'option', answer: 'Yes' };
const dropped = {
  questionIndex: 0,
  question: 'Private?',
  kind: 'option',
  answer: 'Secret',
  notes: 'private note',
  preview: 'private preview',
};

function replay(details: unknown, opts: { text?: string; isError?: boolean } = {}) {
  const { pi, captured } = createMockPi();
  registerAskUserQuestionTool(pi);
  const tool = captured.tools.get('ask_user_question')!;
  const context = { args, state: {}, isError: opts.isError ?? false } as never;
  // Pi builds the call and result components in this order, then renders both.
  const call = tool.renderCall!(args as never, theme, context);
  const pending = call.render(100).join('\n');
  const receipt = tool.renderResult!(
    { content: [{ type: 'text', text: opts.text ?? '' }], details } as never,
    { expanded: true, isPartial: false },
    theme,
    context,
  );
  return { pending, call: call.render(100).join('\n'), receipt: receipt.render(100).join('\n') };
}

/** Round-trip through JSON the way a recorded session persists and replays a tool result. */
function persisted<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

it('renders an undefined optional presentation like the legacy receipt saved by JSON', () => {
  const details = { answers: [answer], cancelled: false, presentedQuestions: undefined };
  const saved = replay(persisted(details));
  expect(saved.call).toBe('Ask Private · Public');
  expect(replay(details)).toEqual(saved);
});

it('keeps the recorded presentation when the outer answer list is damaged', () => {
  const row = replay(persisted({ answers: null, cancelled: true, presentedQuestions: [] }));
  expect(row.call).toBe('Ask');
});

it.each([1, 2])('ignores null answers while replaying %i presented rows', (count) => {
  const presentedQuestions = args.questions.slice(-count).map(({ question }, i) => ({ originalIndex: 2 - count + i, question }));
  const row = replay(persisted({ answers: [null], cancelled: false, presentedQuestions }));
  expect(row.receipt.match(/not answered/g)).toHaveLength(count);
});

it('reveals only presented headers and maps answers by original index, including on replay', () => {
  const details = { answers: [answer], cancelled: false, presentedQuestions: [{ originalIndex: 1, question: 'Needed now: Public?' }] };
  for (const entry of [details, persisted(details)]) {
    const row = replay(entry);
    expect(row.pending).toBe('Ask');
    expect(row.call).toBe('Ask Public');
    expect(row.receipt).toContain('✓ Yes');
    expect(row.receipt).toContain('Needed now: Public?');
    expect(row.receipt).not.toMatch(/Private|not answered/);
  }
});

it('never draws a dropped answer under the retained single row, even when it comes first', () => {
  // The stored answers start with the dropped question's answer: joining by position
  // instead of originalIndex would disclose its answer, note, and preview.
  const details = {
    answers: [dropped, answer],
    cancelled: false,
    presentedQuestions: [{ originalIndex: 1, question: 'Needed now: Public?' }],
  };
  for (const entry of [details, persisted(details)]) {
    const row = replay(entry);
    expect(row.receipt).toContain('✓ Yes');
    expect(row.receipt).not.toMatch(/Secret|private note|private preview/);
  }
});

it('shows not answered rather than a dropped answer when only the dropped answer exists', () => {
  const details = {
    answers: [dropped],
    cancelled: false,
    presentedQuestions: [{ originalIndex: 1, question: 'Needed now: Public?' }],
  };
  for (const entry of [details, persisted(details)]) {
    const row = replay(entry);
    expect(row.receipt).toContain('not answered');
    expect(row.receipt).not.toMatch(/Secret|private note|private preview/);
  }
});

it('treats a completed audit with no questions as distinct from user cancellation', () => {
  const row = replay({ answers: [], cancelled: false, presentedQuestions: [] });
  expect(row.call).toBe('Ask');
  expect(row.receipt).toMatch(/no questions/i);
  expect(row.receipt).not.toMatch(/Private|Public|no answer/);
});

it('replays the original headers for old results without a presentation record', () => {
  const row = replay({ answers: [answer], cancelled: false });
  expect(row.call).toBe('Ask Private · Public');
  expect(row.receipt).toMatch(/Public\s+Yes/);
});

it('keeps the original headers above a legacy failure without a presentation record', () => {
  // A validation failure stored before the audit existed used to render
  // `Ask Private · Public` above the error line; replay must not regress it.
  const legacy = replay({ answers: [], cancelled: true, error: 'too_many_questions' }, { text: 'Error: too many questions' });
  expect(legacy.call).toBe('Ask Private · Public');
  expect(legacy.receipt).toContain('✗ Error: too many questions');
  // The same holds for a call Pi rejected before execute, which has no details at all.
  const rejected = replay(undefined, { text: 'Validation failed for tool "ask_user_question"', isError: true });
  expect(rejected.call).toBe('Ask Private · Public');
  expect(rejected.receipt).toContain('✗ Validation failed');
});

it('stays neutral on new failures that record an explicit empty presentation', () => {
  const row = replay(
    { answers: [], cancelled: true, error: 'session_load_failed', presentedQuestions: [] },
    { text: 'Error: audit failed' },
  );
  expect(row.call).toBe('Ask');
  expect(row.receipt).toContain('✗ Error: audit failed');
});

it.each([
  ['cancelled_before_display', 'Cancelled before display'],
  ['review_failed', 'Question review failed'],
  ['display_failed', 'Could not display the questionnaire'],
  ['closed_unanswered', 'Closed without an answer'],
])('replays distinct localized summaries for %s', (presentationOutcome, label) => {
  const shown = presentationOutcome === 'closed_unanswered';
  const details = {
    answers: [], cancelled: true, presentationOutcome,
    presentedQuestions: shown ? [{ originalIndex: 1, question: 'Public?' }] : [],
  };
  for (const entry of [details, persisted(details)]) {
    const row = replay(entry, { text: 'private failure detail', isError: presentationOutcome.endsWith('failed') });
    expect(row.call).toBe(shown ? 'Ask Public' : 'Ask');
    expect(row.receipt).toContain(label);
    expect(row.receipt).not.toMatch(/private failure detail|Private|Public/);
  }
});

it('ignores malformed persisted indices instead of throwing or reverting to raw questions', () => {
  for (const originalIndex of ['length', '1', 1.5, -1, 2, NaN, null, undefined]) {
    for (const presented of [[{ originalIndex, question: 'Needed now: Public?' }], 'not an array', 3, null]) {
      const row = replay({ answers: [answer], cancelled: false, presentedQuestions: presented });
      expect(row.call).toBe('Ask');
      expect(row.receipt).toMatch(/no questions/i);
      expect(row.receipt).not.toMatch(/Private|Public|Yes/);
    }
  }
});

it('drops only the malformed entry when a valid row survives alongside it', () => {
  const row = replay({
    answers: [answer],
    cancelled: false,
    presentedQuestions: [
      { originalIndex: 'length', question: 'corrupt' },
      { originalIndex: 1, question: 'Needed now: Public?' },
    ],
  });
  expect(row.call).toBe('Ask Public');
  expect(row.receipt).toContain('✓ Yes');
  expect(row.receipt).not.toMatch(/corrupt|Private/);
});

it('drops a presented entry whose question text is missing rather than drawing unaudited wording', () => {
  const row = replay({ answers: [answer], cancelled: false, presentedQuestions: [{ originalIndex: 1 }] });
  expect(row.call).toBe('Ask');
  expect(row.receipt).toMatch(/no questions/i);
  expect(row.receipt).not.toMatch(/Public\?|Yes/);
});

it('carries the presentation record through the real envelope on every outcome', () => {
  const presentedQuestions = [{ originalIndex: 1, question: 'Needed now: Public?' }];
  // Answered: the envelope passes the result through, and replay joins by original index.
  const answered = buildQuestionnaireResponse(
    { answers: [answer], cancelled: false, presentedQuestions },
    args as never,
  );
  const ok = replay(persisted(answered.details));
  expect(ok.call).toBe('Ask Public');
  expect(ok.receipt).toContain('✓ Yes');
  expect(ok.receipt).not.toMatch(/Private/);
  // Cancelled after publication: the decline envelope still carries what was shown.
  const cancelled = buildQuestionnaireResponse(
    { answers: [], cancelled: true, presentedQuestions },
    args as never,
  );
  expect(cancelled.details.presentedQuestions).toEqual(presentedQuestions);
  const declined = replay(persisted(cancelled.details));
  expect(declined.call).toBe('Ask Public');
  expect(declined.receipt).toContain('✗ no answer');
  expect(declined.receipt).not.toMatch(/Private/);
  // Cancelled before publication: the explicit empty record keeps the title neutral.
  const early = buildQuestionnaireResponse(
    { answers: [], cancelled: true, presentedQuestions: [] },
    args as never,
  );
  expect(early.details.presentedQuestions).toEqual([]);
  const neutral = replay(persisted(early.details));
  expect(neutral.call).toBe('Ask');
  // No segments (no answers, no note): canonicalized to a decline, metadata intact.
  const empty = buildQuestionnaireResponse(
    { answers: [], cancelled: false, presentedQuestions },
    args as never,
  );
  expect(empty.content[0]!.text).toBe('User declined to answer questions');
  expect(empty.details.presentedQuestions).toEqual(presentedQuestions);
  const noSegments = replay(persisted(empty.details));
  expect(noSegments.call).toBe('Ask Public');
  expect(noSegments.receipt).not.toMatch(/Private/);
});
