## 1. Reproduce the overwrite

- [x] 1.1 Add a `QuestionnaireSession` keyboard regression: confirm typed text on the first of two questions, return from the second with Shift+Tab, and press Enter without editing. Assert that the custom row is active on return and that the final submitted answer is still custom with the same text. Verify the test fails on the old behavior with `npm test -- state/questionnaire-session.test.ts`.

## 2. Restore focus on return

- [x] 2.1 Update the tab transition in `state/state-reducer.ts` to resolve the custom row by kind for a confirmed single-select custom answer. Set the focused row and input mode together; reuse the current draft-first buffer restoration and leave the saved answer untouched until confirmation. Keep Tab and Shift+Tab available while editing a confirmed custom answer and persist any draft during those transitions. Verify with the session regression from 1.1 and a tab round-trip that keeps edits unconfirmed.
- [x] 2.2 Update the reducer test that expects row zero for a confirmed custom answer, and cover retained drafts (including empty drafts) and draft-only tabs. Preserve the tests for predefined answers and multi-select Next focus. Verify with `npm test -- state/state-reducer.test.ts state/key-router.test.ts`.
- [x] 2.3 Verify that edited text can be confirmed after returning and that a user can still move to and explicitly confirm a predefined option. Exercise both paths through the session tests, then run `npm test`.
