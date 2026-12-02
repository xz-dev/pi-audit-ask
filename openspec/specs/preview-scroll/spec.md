# preview-scroll Specification

## Purpose

Let users read an entire long option preview inside a terminal questionnaire when PageUp or PageDown is intercepted by the terminal, without requiring another shortcut.

## Requirements

### Requirement: Click to scroll a long preview
A mouse-capable TUI SHALL provide discoverable up and down click targets for an overflowing Ask preview. Each primary-button click SHALL scroll the active preview one rendered row in the indicated direction within its content bounds, without selecting an answer, submitting, moving keyboard focus or scrolling the terminal transcript. Wheel-only support SHALL NOT satisfy this requirement.

#### Scenario: Read both ends using clicks alone
- **WHEN** the user repeatedly clicks down from the beginning of a long preview, then up again, without sending any key
- **THEN** the final content row and then the first content row become visible, with the selected option, draft and transcript position unchanged.

#### Scenario: Content fits or an edge is reached
- **WHEN** the preview fits or the user clicks toward an edge already reached
- **THEN** no blank rows appear, and no answer or navigation action fires.

### Requirement: Preserve existing input behavior outside the new controls
The fork SHALL default to Alt+J for down and Alt+K for up, moving one rendered row per keypress within bounds. It SHALL honor explicit keyboard overrides (including `off`) and SHALL NOT use PageUp or PageDown for preview scrolling by default. It SHALL NOT leave mouse tracking enabled on behalf of Ask after the questionnaire closes. RPC clients SHALL NOT need terminal pointer support.

#### Scenario: Continue using the terminal after Ask
- **WHEN** a user answers or cancels the terminal questionnaire
- **THEN** terminal mouse behavior returns to its previous state, and the next questionnaire still supports the configured keyboard bindings.
