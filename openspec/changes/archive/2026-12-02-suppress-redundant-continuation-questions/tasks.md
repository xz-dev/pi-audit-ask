## 1. Capture the review cases

- [x] 1.1 Extend the existing manual reviewer-quality fixture with the two Chinese continuation histories and the first-public-push case from the delta spec. Verify that the pair has identical question text and options, differs only in the user's checkpoint, and exposes neither the expected verdict nor the later user correction to the reviewer.
- [x] 1.2 Run all three cases with the current default guidance through the production review entry point. Record the model, policy revision, dispositions and bases as the baseline; flag missing verdicts separately rather than treating them as passes or failures of the policy.

## 2. Refine the default guidance

- [x] 2.1 Update `audit/policy.ts` to distinguish an in-scope prerequisite from a new user decision and require a grounded basis in either case. Verify with the existing audit prompt and configuration tests that custom guidance still replaces the default and the host protocol is unchanged.

## 3. Verify judgment and delivery

- [x] 3.1 Repeat the three cases with the revised default guidance on the same model and compare with the baseline. Record whether routine continuation is `resolved` from existing evidence, the explicit checkpoint is retained because of that checkpoint, and the first public push is retained because of disclosure. Assess the reasons, not exact wording.
- [x] 3.2 Run the existing audit and Ask delivery tests. Verify that a resolved-only batch yields no questionnaire, waiting signal or human answer and that a retained question remains answerable through the normal channels.
