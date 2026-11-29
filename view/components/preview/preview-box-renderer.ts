import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { DEFAULT_PREVIEW_SCROLL_DOWN_KEY, DEFAULT_PREVIEW_SCROLL_UP_KEY, formatKeySpecForDisplay } from "../../../config.ts";
import type { PreviewClickZone } from "../../preview-click-zones.ts";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/g;
const ANSI_OSC8_RE = /\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g;
const FENCE_MARKER_RE = /^`{3}/;

/** Top + bottom border rows consumed by `renderBorderedBox`. */
export const BORDER_VERTICAL_OVERHEAD = 2;
/** Left + right vertical bar columns (`│ ... │`) consumed by `renderBorderedBox`. */
export const BORDER_HORIZONTAL_OVERHEAD = 2;
/** Inner horizontal padding (1 col) between each border bar and content area. */
export const BORDER_INNER_PADDING_HORIZONTAL = 1;
/** Floor for the preview box's inner content width — CC parity (`PreviewBox.minWidth`). */
export const BOX_MIN_CONTENT_WIDTH = 40;

/**
 * Drops fenced-code-block marker lines (` ``` ` opener/closer) from rendered markdown.
 * pi-tui's Markdown emits literal opening ` ```lang ` and closing ` ``` ` lines around
 * code blocks; this strip leaves only the highlighted code body. Inline code
 * (`codespan`) is unaffected — pi-tui already renders it without backticks.
 */
export function stripFenceMarkers(lines: readonly string[]): string[] {
	return lines.filter((line) => {
		const clean = line.replace(ANSI_SGR_RE, "").replace(ANSI_OSC8_RE, "");
		return !FENCE_MARKER_RE.test(clean);
	});
}

/**
 * Center `indicator` in a border row's dash span, truncating oversized text with a
 * trailing ellipsis rather than breaking the frame. No indicator → plain dashes.
 */
function borderRowDashSpan(dashSpan: number, indicator: string | undefined): string {
	if (indicator === undefined) return repeatDash(dashSpan);
	const space = dashSpan - visibleWidth(indicator);
	if (space < 0) return truncateToWidth(indicator, dashSpan, "…", true);
	const leftFill = "─".repeat(Math.max(0, Math.floor(space / 2)));
	const rightFill = "─".repeat(Math.max(0, space - leftFill.length));
	return `${leftFill}${indicator}${rightFill}`;
}

function scrollIndicator(arrow: string, hidden: number, label: string | null | undefined, defaultLabel: string): string {
	return ` ${arrow} ${hidden} lines hidden · click${label === null ? "" : ` or ${label ?? defaultLabel}`} `;
}

/** Render the box and report the actual border rows that carry scroll controls. */
export function renderBorderedBox(
	lines: readonly string[],
	width: number,
	colorFn: (s: string) => string,
	hidden = 0,
	scroll?: {
		up: boolean;
		down: boolean;
		upLabel?: string | null;
		downLabel?: string | null;
		reportClickZone?: (zone: PreviewClickZone) => void;
	},
): string[] {
	const dashSpan = Math.max(1, width - BORDER_HORIZONTAL_OVERHEAD);
	const contentInner = Math.max(1, dashSpan - 2 * BORDER_INNER_PADDING_HORIZONTAL);
	const pad = " ".repeat(BORDER_INNER_PADDING_HORIZONTAL);
	const up = hidden > 0 && scroll?.up === true;
	const down = hidden > 0 && scroll?.down === true;
	const upIndicator = up ? scrollIndicator("▲", hidden, scroll.upLabel, formatKeySpecForDisplay(DEFAULT_PREVIEW_SCROLL_UP_KEY)) : undefined;
	const out = [colorFn(`┌${borderRowDashSpan(dashSpan, upIndicator)}┐`)];
	for (const line of lines) {
		const padded = truncateToWidth(line, contentInner, "", true);
		out.push(`${colorFn("│")}${pad}${padded}${pad}${colorFn("│")}`);
	}
	const downIndicator = down
		? scrollIndicator("▼", hidden, scroll.downLabel, formatKeySpecForDisplay(DEFAULT_PREVIEW_SCROLL_DOWN_KEY))
		: hidden > 0 && scroll === undefined
			? ` ✂ ── ${hidden} lines hidden ── `
			: undefined;
	out.push(colorFn(`└${borderRowDashSpan(dashSpan, downIndicator)}┘`));
	// A truncated indicator needs room for the leading space, arrow, and ellipsis.
	if (dashSpan >= 3) {
		const colEnd = dashSpan + BORDER_HORIZONTAL_OVERHEAD - 1;
		if (up) scroll.reportClickZone?.({ direction: "up", row: 0, colStart: 0, colEnd });
		if (down) scroll.reportClickZone?.({ direction: "down", row: out.length - 1, colStart: 0, colEnd });
	}
	return out;
}

function repeatDash(n: number): string {
	return "─".repeat(Math.max(0, n));
}

/**
 * Compute box dimensions from content lines. Pure of args.
 *
 * CC parity:
 *   contentWidth = max(minWidth, widestRenderedLine)
 *   boxWidth     = min(contentWidth + 4, effectiveMaxWidth)
 *
 * Trailing whitespace is stripped before measuring because pi-tui's
 * `Markdown.render(width)` pads every line to `width`, which would otherwise force
 * the box to fill the whole column allocation.
 */
export function computeBoxDimensions(
	contentLines: readonly string[],
	maxInnerWidth: number,
): { innerWidth: number; boxWidth: number } {
	let widest = Math.min(BOX_MIN_CONTENT_WIDTH, maxInnerWidth);
	for (const line of contentLines) {
		const w = visibleWidth(line.replace(/\s+$/, ""));
		if (w > widest) widest = w;
	}
	const innerWidth = Math.min(widest, maxInnerWidth);
	const boxWidth = innerWidth + BORDER_HORIZONTAL_OVERHEAD + 2 * BORDER_INNER_PADDING_HORIZONTAL;
	return { innerWidth, boxWidth };
}
