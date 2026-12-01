# Notify when the Ask questionnaire appears

Ask rings the terminal bell when the final questionnaire first appears and can be answered. To send that same alert through [pi-notify](https://github.com/xz-dev/pi-notify), use the `ask-user-question-shown` hook. It fires once per Ask call, after the first terminal frame. It does not fire during review, when all questions are removed, or when a call ends before display. RPC clients keep their own dialogs; the RPC request does not confirm that the client displayed them.

## Migrate an existing pi-notify binding

1. Back up `pi-notify.json` in your Pi agent directory (usually `~/.pi/agent/`). Check the trusted project config at `.pi/pi-notify.json` as well, if present.
2. Remove only the `events["tool_execution_start:ask_user_question"]` entry. Do not also route `rpiv:ask-user:prompt`, the legacy `rpiv:ask-user:blocked` event, or a bridge from either event to a human notification. They do not confirm display. Leave other bindings untouched.
3. Merge the hook from the [example configuration](pi-notify-ask.example.json) into the existing `hooks` object. Keep `delayMs` at `0` and omit a `bel` action: Ask already rings once. The example uses pi-notify's OSC backend for system notifications.
4. If you also use a custom delivery action, retain that destination and get its body from the same `notification.values.QUESTION_*` fields. Migrated commands can read `PI_NOTIFY_QUESTION_1` through `PI_NOTIFY_QUESTION_4` as data; do not interpolate question strings into shell code or read `event.args` from the old tool event. For messages to an external service, keep the existing trusted delivery configuration.
5. Start a new Pi session and try an Ask that survives review. For rollback, restore the backup and the compatible Ask version together; the old trigger will again alert before review.

## Hook data

The hook carries `QUESTION_1` through `QUESTION_4` in questionnaire order, omitting keys for missing questions. A question includes any context shown with it after review, but not options, previews, answers, or private review reasons. Questions longer than the semantic protocol allows are shortened with `…` in the notification only. The questionnaire itself is unchanged.
