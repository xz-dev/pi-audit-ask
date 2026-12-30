# pi-audit-ask

**Answer fewer questions in [Pi](https://github.com/earendil-works/pi).**

If you already asked for a CSV export, Pi can skip “Which format?” and ask “Which rows should I export?” Pick an option, compare previews, or type your own answer. If your earlier answers settle every question, no dialog opens.

## Install

Use Node.js 22.19 or newer with an interactive terminal or an [RPC/ACP client](docs/hosts.md). Disable any other `ask_user_question` extension first.

```sh
pi install git:github.com/xz-dev/pi-audit-ask
```

Restart Pi.

## Try it

> Add a CSV export. Ask me which rows to include.

Use `↑` and `↓` to choose, `Enter` to confirm, or `Esc` to cancel.

Reviews use your session model and context, so they can cost extra. The reviewer can use permitted tools, including `bash` by default. [Limit its tools in settings](docs/configuration.md#auditprompt-and-audittooldenylist).

[Preview](docs/cover.png) · [Keyboard shortcuts](docs/keyboard.md) · [Notifications](docs/notifications.md) · [Languages](docs/localization.md) · [Tool reference](docs/tool-schema.md)

## License

[AGPL-3.0-only](LICENSE). Based on [rpiv-ask-user-question](UPSTREAM.md). Code contributed before `fb7f48e` retains its [MIT notices](LICENSE-MIT).
