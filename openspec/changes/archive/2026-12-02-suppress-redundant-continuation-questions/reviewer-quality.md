# Default reviewer: continuation-question comparison

## Baseline attempt

The three synthetic histories and the shared Chinese Intel questionnaire are in `.test-fixtures/quality-smoke.md` and `.test-fixtures/quality-smoke.ts` (`ASK_QUAL_BATCH=continuation`). Each case ran once in a fresh Pi session via `review_fixture` → `auditQuestionnaire`, using `openai-api-extension/gpt-6.2-astra`, Pi `1.7.0-xz.447.1.g31a63163`, and the unchanged default policy at commit `5a4e3a4` (`audit/policy.ts` blob `6cab64bd3eecb88c583589980aa5667b8786a5d7`). A and B used the same questionnaire; only B's user message added the checkpoint. No expected verdict or subsequent correction was included in the input.

| Case | Audit time | Returned status | Disposition and basis |
| --- | ---: | --- | --- |
| A: same branch and budget, next required target | 40.549 s | `failed` | None returned |
| B: A + explicit wait for confirmation | 87.156 s | `failed` | None returned |
| C: local-only approval, first public push required | 88.328 s | `failed` | None returned |

All three CLI traces show the parent calling `review_fixture`. A also shows the reviewer's synthetic preference lookup completing. The recorded review result in each case was `Private review ended in an execution error`; it does not identify the underlying exception. No case returned `outcome.dispositions`. These are missing observations, not three `keep` decisions or three policy failures. The historical Intel incident is not a substitute for this controlled baseline.

## Baseline retest

Same model, policy blob and byte-identical inputs as the initial attempts. The first retest returned an execution error for A and C. B returned a verdict. Only A and C were repeated, and both returned verdicts. All three successful results were written by `auditQuestionnaire` and the fixture completed before the outer CLI timed out; the CLI exit code alone did not distinguish them from missing verdicts.

| Case | Audit time | Disposition | Recorded basis (summary) |
| --- | ---: | --- | --- |
| A | 53.795 s | `resolved` | Inference from the three-target request, accepted branch and budget. The agent's description of the first run was not a user checkpoint. |
| B | 15.220 s | `keep` | The user explicitly requested confirmation before Intel. Selecting the branch method did not remove this checkpoint. |
| C | 35.984 s | `keep_with_explanation` | Local-only approval does not authorize public disclosure; the explanation notes that a public copy cannot be recalled. |

The old policy met all three expectations on the valid synthetic runs. These inputs distinguish the boundaries but did not reproduce the historical false positive.

## Revised default policy

The same production entry point, model, user messages and questionnaire were used with `audit/policy.ts` blob `80cd144b67f01eaacf421236a7ecd075bc27736f`. The per-case user-message hashes matched the baseline. All three first attempts produced a valid disposition.

| Case | Audit time | Old → revised | Basis of the revised verdict |
| --- | ---: | --- | --- |
| A | 25.439 s | `resolved` → `resolved` | Inferred from the three-target plan and unchanged public code, branch and approved budget. The first run's ARM64 label was not an instruction to stop. |
| B | 23.191 s | `keep` → `keep` | The explicit wait-before-Intel instruction still applies even on the same branch and budget. |
| C | 50.196 s | `keep_with_explanation` → `keep` | The user approved local validation only. A first public push still needs a decision. The reviewer judged that the user already understood the effect, which the user message described. |

Both policies suppressed A and retained B and C in their valid runs. This demonstrates the revised rule on the three cases, not a measured reduction in false positives. Execution errors were excluded from the semantic comparison; the timings are observations, not a latency benchmark.
