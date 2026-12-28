// Geometry for the Lab's two charts (inline SVG, Q39). Pure: values are 0-1 and clamped, sizes are in the caller's
// units. A missing value leaves its slot empty so the other bars keep their positions.

const clamp01 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : null);

/**
 * Grouped vertical bars: one group per metric, one bar per config (in the given order), bottom-aligned.
 * `values[metric][config]` is 0-1 (the hit rate is shown as a % by the caller, the geometry is still 0-1).
 * @param {{ metrics: string[], configs: string[], values: Record<string, Record<string, number | null | undefined>>,
 *   width: number, height: number, groupGap?: number, barGap?: number, labelGap?: number }} p
 * @returns {{ groups: { metric: string, x: number, width: number, bars: { config: string, value: number, x: number,
 *   y: number, width: number, height: number, labelX: number, labelY: number }[] }[] }}
 */
export function groupedBars({ metrics, configs, values, width, height, groupGap = 40, barGap = 6, labelGap = 4 }) {
  const gaps = Math.max(metrics.length - 1, 0) * groupGap;
  const groupWidth = metrics.length ? Math.max((width - gaps) / metrics.length, 0) : 0;
  const barWidth = configs.length ? Math.max((groupWidth - (configs.length - 1) * barGap) / configs.length, 0) : 0;
  const groups = metrics.map((metric, g) => {
    const x = g * (groupWidth + groupGap);
    const bars = [];
    configs.forEach((config, c) => {
      const value = clamp01(values?.[metric]?.[config]);
      if (value === null) return;
      const barX = x + c * (barWidth + barGap);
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
