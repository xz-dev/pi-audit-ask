import type { Theme } from '@earendil-works/pi-coding-agent';
import { createMockPi, makeTheme } from '@juicesharp/rpiv-test-utils';
import { expect, it } from 'vitest';
import { registerAskUserQuestionTool } from '../ask-user-question.ts';

const args = { questions: ['Private', 'Public'].map(header => ({ header, question: header + '?' })) };
const theme = makeTheme() as unknown as Theme;
const answer = { questionIndex: 1, question: 'Public?', kind: 'option', answer: 'Yes' };

function replay(details: Record<string, unknown>) {
  const { pi, captured } = createMockPi();
  registerAskUserQuestionTool(pi);
  const tool = captured.tools.get('ask_user_question')!;
  const context = { args, state: {}, isError: false } as never;
  // Pi builds the call and result components in this order, then renders both.
  const call = tool.renderCall!(args as never, theme, context);
  const pending = call.render(100).join('\n');
  const receipt = tool.renderResult!({content: [], details} as never, {expanded:true,isPartial:false}, theme, context);
  return { pending, call: call.render(100).join('\n'), receipt: receipt.render(100).join('\n') };
}

it('reveals only presented headers and maps answers by original index, including on replay', () => {
  const details = { answers: [answer], cancelled: false, presentedQuestions: [{ originalIndex: 1, question: 'Needed now: Public?' }] };
  for (const entry of [details, JSON.parse(JSON.stringify(details))]) {
    const row = replay(entry);
    expect(row.pending).toBe('Ask');
    expect(row.call).toBe('Ask Public');
    expect(row.receipt).toContain('✓ Yes');
    expect(row.receipt).toContain('Needed now: Public?');
    expect(row.receipt).not.toMatch(/Private|not answered/);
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
