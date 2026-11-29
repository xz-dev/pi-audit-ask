import { describe, expect, it } from "vitest";
import { renderBorderedBox } from "./components/preview/preview-box-renderer.ts";
import { hitTestPreviewClickZone, offsetPreviewClickZones, type PreviewClickZone } from "./preview-click-zones.ts";

const accent = (s: string) => `\x1b[36m${s}\x1b[39m`;

describe("renderBorderedBox click geometry", () => {
	it("reports colored, truncated border controls at their rendered rows and columns", () => {
		const zones: PreviewClickZone[] = [];
		const lines = renderBorderedBox(["body"], 13, accent, 8, {
			up: true,
			down: true,
			reportClickZone: (zone) => zones.push(zone),
		});
		expect(lines[0]).toContain("▲");
		expect(lines[2]).toContain("▼");
		expect(zones).toEqual([
			{ direction: "up", row: 0, colStart: 0, colEnd: 12 },
			{ direction: "down", row: 2, colStart: 0, colEnd: 12 },
		]);
	});

	it("does not report a zone for a plain border or an arrow in the body", () => {
		const zones: PreviewClickZone[] = [];
		const lines = renderBorderedBox(["└─▼─┘"], 44, accent, 0, {
			up: false,
			down: false,
			reportClickZone: (zone) => zones.push(zone),
		});
		expect(lines[1]).toContain("└─▼─┘");
		expect(zones).toEqual([]);
	});
});

describe("hitTestPreviewClickZone", () => {
	const zones = offsetPreviewClickZones([{ direction: "up", row: 0, colStart: 0, colEnd: 12 }], 2, 5);

	it("hits both corners inclusively after layout offsets", () => {
		expect(hitTestPreviewClickZone(zones, 5, 2)?.direction).toBe("up");
		expect(hitTestPreviewClickZone(zones, 17, 2)?.direction).toBe("up");
	});

	it("misses outside the span or on other rows", () => {
		expect(hitTestPreviewClickZone(zones, 4, 2)).toBeUndefined();
		expect(hitTestPreviewClickZone(zones, 18, 2)).toBeUndefined();
		expect(hitTestPreviewClickZone(zones, 5, 1)).toBeUndefined();
	});
});
