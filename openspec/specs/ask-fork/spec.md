# ask-fork Specification

## Purpose

Provide a standalone, traceable fork of the complete Ask package so users can replace their patched installation without losing questionnaire controls or external integrations.

## Requirements

### Requirement: Reproducible full Ask baseline
The fork SHALL include the latest upstream Ask package at a recorded import commit, its tests, necessary fixtures, license and applicable downstream patches. It SHALL record upstream and patch revisions and which patches are already present upstream.

#### Scenario: Verify the imported release
- **WHEN** a maintainer checks the imported baseline
- **THEN** the pinned sources explain the package contents, including Ctrl+C draft clearing, preview scrolling and configurable preview scroll keys, without applying an upstreamed patch twice.

### Requirement: Replace the installed Ask without changing callers
The fork SHALL install independently as the provider of `ask_user_question`, preserve its existing input, configuration and question presentation features, and retain the upstream answer, cancellation and notification contracts for the questions that reach users.

#### Scenario: An approved question uses existing integrations
- **WHEN** the fork is installed instead of the old Ask and an approved questionnaire contains option previews and a custom answer
- **THEN** the existing TUI or RPC path can collect a response, and external prompt/answer listeners can identify and answer the displayed question without a new tool name.
