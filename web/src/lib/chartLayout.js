// Geometry for the Lab's two charts (inline SVG, Q39). Pure: values are 0-1 and clamped, sizes are in the caller's
// units. A missing value leaves its slot empty so the other bars keep their positions.

const clamp01 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : null);

export const BAR_WIDTH = 26;
export const BAR_GAP = 6; // between bars of one group
export const MIN_GROUP_GAP = 40; // between groups; they spread out beyond this when the plot is wider

const groupWidthOf = (configs, barWidth) => configs * barWidth + Math.max(configs - 1, 0) * BAR_GAP;

/** The narrowest plot that still gives every bar its full width and every group 40 of air. */
export const minPlotWidth = (groups, configs) =>
  groups * groupWidthOf(configs, BAR_WIDTH) + Math.max(groups - 1, 0) * MIN_GROUP_GAP;

/**
 * Grouped vertical bars: one group per metric, one bar per config (in the given order), bottom-aligned. Bars keep
 * their Figma size (26 wide, 6 apart); the groups are spread evenly across `width` (first at 0, last ending at
 * `width`, space-between) and never closer than 40. Only when the plot is narrower than that do the bars shrink.
 * `values[metric][config]` is 0-1 (the hit rate is shown as a % by the caller, the geometry is still 0-1).
 * @param {{ metrics: string[], configs: string[], values: Record<string, Record<string, number | null | undefined>>,
 *   width: number, height: number, labelGap?: number }} p
 * @returns {{ groups: { metric: string, x: number, width: number, bars: { config: string, value: number, x: number,
 *   y: number, width: number, height: number, labelX: number, labelY: number }[] }[] }}
 */
export function groupedBars({ metrics, configs, values, width, height, labelGap = 4 }) {
  const n = metrics.length;
  const c = configs.length;
  let barWidth = BAR_WIDTH;
  let groupWidth = groupWidthOf(c, barWidth);
  let step = 0; // distance from one group's left edge to the next one's
  if (n > 1) {
    const gap = (width - n * groupWidth) / (n - 1);
    if (gap >= MIN_GROUP_GAP) step = groupWidth + gap;
    else {
      // Too narrow for full-size bars: keep the 40 gaps and shrink the bars.
      groupWidth = Math.max((width - (n - 1) * MIN_GROUP_GAP) / n, 0);
      barWidth = c ? Math.max((groupWidth - (c - 1) * BAR_GAP) / c, 0) : 0;
      step = groupWidth + MIN_GROUP_GAP;
    }
  }
  const groups = metrics.map((metric, g) => {
    const x = g * step;
    const bars = [];
    configs.forEach((config, i) => {
      const value = clamp01(values?.[metric]?.[config]);
      if (value === null) return;
      const barX = x + i * (barWidth + BAR_GAP);
      const h = value * height;
      bars.push({
        config,
        value,
        x: barX,
        y: height - h,
        width: barWidth,
        height: h,
        labelX: barX + barWidth / 2,
        labelY: height - h - labelGap,
      });
    });
    return { metric, x, width: groupWidth, bars };
  });
  return { groups };
}

/**
 * Horizontal bars of recall by question type: per type a row per config, the fill is `value * trackWidth` wide.
 * @param {{ types: string[], configs: string[], values: Record<string, Record<string, number | null | undefined>>,
 *   trackWidth: number }} p
 * @returns {{ type: string, rows: { config: string, value: number, width: number }[] }[]}
 */
export function typeBars({ types, configs, values, trackWidth }) {
  return types.map((type) => ({
    type,
    rows: configs.flatMap((config) => {
      const value = clamp01(values?.[type]?.[config]);
      return value === null ? [] : [{ config, value, width: value * trackWidth }];
    }),
  }));
}
