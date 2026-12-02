## 1. Move live phases into each Ask card

- [x] 1.1 Confirm the baseline in the existing terminal fixture: review and retry are visible in the footer, not in the Ask card. Make the fixture distinguish the two locations so it catches the missing behavior.
- [x] 1.2 Publish per-call review, retry, preparation, and waiting through Pi's partial result path and render them separately from the final receipt; remove the shared Ask footer status. Verify the card updates in place, never shows waiting before an answerable frame, and does not expose unreviewed questions or review detail. Verify one call's completion leaves a concurrent call's card alone.

## 2. Move temporary notices into the same card

- [x] 2.1 Route the overlay-reopen instruction into its own live card and remove the standalone notice. Verify hide and reopen with the configured shortcut, including hint removal on reopen and unchanged inline collapse behavior.
- [x] 2.2 Route external-editor failures into the card without replacing the phase. Force a failed editor launch and verify that the draft is intact, typing and submission still work, and no standalone notice is added.

## 3. Verify final history and unchanged integrations

- [x] 3.1 Verify the card shows only the final answer or appropriate outcome after completion and after reopening a session. Cover early cancellation, no retained questions, failure, and a late update after settlement; no live phase or temporary notice should reappear.
- [x] 3.2 Run `npm test` and the existing terminal smoke cases for status, overlay, partial visibility, and early answer. Verify no Ask banner/standalone notice, unchanged display-hook and bell ordering, and unchanged answering via RPC and external listeners using the existing integration coverage.
