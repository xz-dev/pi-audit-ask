# Ask import provenance

Baseline: `juicesharp/rpiv-mono@7c669d0837cd08497dc34c53a7a17fdfa1a949ee`, directory `packages/rpiv-ask-user-question` (2.16.0). The installed `xz-dev/rpiv-mono@release/ask-user-question` was `3c8e646195258f74fa0fa087af6f549f12a26b50`; its `.downstream-source` records upstream `e96cc4e594ff8615cc2d7f2c7f66b0f1549fc312`, **not** the new import base. The diff between upstream pins includes 104 Ask files and changes to config, i18n and test-utils; matching version strings are not proof of identical trees.

To reproduce the source, start at the baseline above. In order, apply the binary diff of each range restricted to `packages/rpiv-ask-user-question` with `git apply --3way`. All three apply cleanly. The resulting Ask subtree before standalone packaging is `e9de15875c4cb2faabdfaf2dcde4d0b2b95eb6b2`.

| Patch / upstream commit | Disposition |
| --- | --- |
| `46dbdfd78ab631bbf3ce41c2618bb173a5ec2725..0a864397e8f9cb9416d3df6d6775c0def18365dd` | Keep Ctrl+C draft clearing; patch changes key routing, reducer and tests. |
| `46dbdfd78ab631bbf3ce41c2618bb173a5ec2725..5415364c7dcca5128878b447a613fca61442efc4` | Keep resolved preview scrolling patch, not the unmerged PR in isolation. |
| `5415364c7dcca5128878b447a613fca61442efc4..1e082c160c7b2f8eea114662cf629a379a55994c` | Keep preview key overrides on top of scrolling. |
| `a0d6714d50aa75cff6d3dccec4d772f42c345c5a` / `feea16263953cffc9492abab8dd3682ad0efa579` | Bottom/editor slot default and cursor preservation are already ancestors of the new upstream; do not reapply. |
| Todo overlay patches | Not part of Ask. |

At the same upstream pin the `rpiv-config`, `rpiv-i18n` and `test-utils` source trees are `09be32605b406dcfcd2626b68a8ebfc366ad0b6f`, `756b0daccc38b020229cf5e7ce6f39044be83e21` and `6c877a6b711f446e456318695169e64ae60734d8` respectively. The first is a runtime dependency, the second an optional integration, and the last provides monorepo test fixtures. Source licenses stay with the imported code.
