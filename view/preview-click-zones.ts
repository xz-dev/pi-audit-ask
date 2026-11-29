/** An active preview border segment, in zero-based display rows and columns. */
export interface PreviewClickZone {
	direction: "up" | "down";
	row: number;
	/** Inclusive left and right border corners. */
	colStart: number;
	colEnd: number;
}

/** Translate box geometry into its containing layout's coordinate space. */
export function offsetPreviewClickZones(
	zones: readonly PreviewClickZone[],
	rows: number,
	columns = 0,
): PreviewClickZone[] {
	return zones.map(({ direction, row, colStart, colEnd }) => ({
		direction,
		row: row + rows,
		colStart: colStart + columns,
		colEnd: colEnd + columns,
	}));
}

/** Hit-test a component-local mouse position against the frame's zones. */
export function hitTestPreviewClickZone(
	zones: readonly PreviewClickZone[],
	x: number,
	y: number,
): PreviewClickZone | undefined {
	return zones.find((zone) => zone.row === y && x >= zone.colStart && x <= zone.colEnd);
}
