# pi-audit-ask

A [Pi](https://github.com/badlogic/pi-mono) extension that lets the model ask structured questions—after a private review removes questions you do not need to answer. It is an MIT-licensed fork of [rpiv-ask-user-question](https://github.com/juicesharp/rpiv-mono/tree/main/packages/rpiv-ask-user-question); import details are in [UPSTREAM.md](UPSTREAM.md).

[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue.svg)](LICENSE)

<div align="center">
  <img src="docs/cover.png" alt="A tabbed terminal questionnaire asking which development task is being planned, with numbered options and key hints" width="50%">
</div>

## Install

Only one package should provide `ask_user_question`. Check the installed source, remove the old Ask provider, then install this repository:

```sh
pi list
pi remove git:github.com/xz-dev/rpiv-mono@release/ask-user-question
pi install git:github.com/xz-dev/pi-audit-ask
```

Restart Pi. To roll back, run `pi remove git:github.com/xz-dev/pi-audit-ask`, reinstall the source you removed, and restart. Existing Ask configuration is preserved.

## What it adds

- **Private review before the dialog opens.** The reviewer uses the current request, earlier answers, and applicable preferences. It drops settled questions and leaves reversible internal details to the agent. If review fails, the original questions are not shown as a fallback.
- **One-line preview scrolling.** `Alt+J` moves down and `Alt+K` moves up by one rendered row. In Pi fullscreen mode, clicking the `▼` or `▲` border does the same. Neither action changes the selected option or the terminal transcript. `PageUp` and `PageDown` are left to the terminal or transcript by default.
- **The original structured questionnaire.** A call can contain up to four questions, each with 2–4 choices plus `Type something.` Preview panes can compare code, diagrams, or configuration. Notes, collapse, localization, and RPC/ACP hosts remain available.

## Quick start

Ask Pi to perform a task that contains a real decision:

> Add caching to the API client.

If the reviewer keeps a question, move with `↑`/`↓`, choose with `Enter`, and use `n` for a note. `Esc` cancels. In a multi-question dialog, `Tab` moves between questions and the Submit tab reviews the answers.

The Ask card shows the current review step, for example `Attempt 2/3 · Investigation 4/10 · Waiting for model reply · 5s`. The timer measures the current action, not the entire review. Checking evidence stays in the same round. Retries share the ten investigation rounds. If the reviewer needs extra time to submit a verdict, the card switches to `Submission 1/5`. A later submission-only retry shows `Submission 1/1`.

If a question remains, the card changes to `Preparing questionnaire`, then `Waiting for your answer`. The bell rings only when the final questionnaire appears. If you use pi-notify, [migrate the tool-start binding](docs/notifications.md) to avoid alerts before review.

![Single-question dialog with four numbered options and a Type something row](docs/single-question.jpg)

![Submit tab reviewing answers and naming unanswered questions](docs/submit-tab.jpg)

## Configuration

Optional settings are read from `~/.config/rpiv-ask-user-question/config.json`. The package never writes this file.

| Setting | Default | Purpose |
| --- | --- | --- |
| `auditPrompt` | built-in policy | Replace the reviewer's decision guidance |
| `auditToolDenylist` | `[]` | Additional tools the reviewer cannot call |
| `previewScrollDownKey` | `"alt+j"` | Scroll a preview down one row |
| `previewScrollUpKey` | `"alt+k"` | Scroll a preview up one row |
| `collapseKey` | `"ctrl+]"` | Collapse or expand the dialog |
| `notesKey` | `"n"` | Open the notes editor |

```json
{
  "auditPrompt": "Keep only unresolved decisions with user-visible consequences. Use current requirements and relevant past preferences; do not guess.",
  "auditToolDenylist": ["bash"],
  "previewScrollDownKey": "alt+j",
  "previewScrollUpKey": "alt+k"
}
```

The reviewer uses the model configured for the current Pi session. It cannot ask you itself. Native `write` and `edit` are always excluded, while `bash` remains available by default when Pi permits it. The denylist is therefore not a filesystem sandbox, and ordinary host permission prompts still apply.

## Documentation

- [Keyboard and layout](docs/keyboard.md)
- [Configuration](docs/configuration.md)
- [Tool schema](docs/tool-schema.md)
- [Hosts and runtime behavior](docs/hosts.md)
- [Localization](docs/localization.md)

## Requirements

- Node.js 22 or newer.
- Pi with an interactive terminal or an RPC/ACP host. Non-interactive runs do not expose the tool.
- At least 100 columns for side-by-side previews; narrower terminals stack the preview below the options.

Optional [`@juicesharp/rpiv-i18n`](https://www.npmjs.com/package/@juicesharp/rpiv-i18n) localizes the dialog chrome and adds `/languages`.

## Development

```sh
npm ci
npm test
```

## License

Licensed under [AGPL-3.0-only](LICENSE). Code contributed before fb7f48e was released under the MIT License (see [LICENSE-MIT](LICENSE-MIT)); those notices are retained. Copyright notices for juicesharp and xz-dev are in [LICENSE-MIT](LICENSE-MIT).
