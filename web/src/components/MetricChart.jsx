import { useEffect, useRef, useState } from "react";
import { groupedBars, minPlotWidth } from "../lib/chartLayout.js";
import { compareDelta, formatMetric, METRICS } from "../lib/labData.js";
import ChartCard from "./ChartCard.jsx";
import ChartTable from "./ChartTable.jsx";
import styles from "./MetricChart.module.css";

const PLOT_W = 850; // Figma plot width at 1440 px; the real width is measured (below)
const PLOT_H = 150; // a value of 1.00 is 150 tall
const TOP = 18; // room for the value label above the tallest bar
const LABEL_Y = TOP + PLOT_H + 20; // group label baseline

/** "Hit rate at k=5: naive 100%, ast 100%, ...; Recall at k=5: ..." (every value, for the accessible name). */
function summary(k, configs, overall) {
  return METRICS.map((m) => {
    const parts = configs
      .filter((c) => overall[c] && typeof overall[c][m.key] === "number")
      .map((c) => `${c} ${formatMetric(m.key, overall[c][m.key])}`);
    return `${m.label} at k=${k}: ${parts.join(", ") || "no data"}`;
  }).join("; ");
}

/**
 * "All metrics at k = 5": grouped vertical bars (inline SVG, no animation) with a value label on every bar, a legend in
 * fixed config order and a table view with the same numbers (plus a delta per metric when a run is compared).
 * @param {{ k: number | string, configs: string[], overall: Record<string, Record<string, number>>,
 *   compare?: { label: string, overall: Record<string, Record<string, number>> } | null }} props
 */
export default function MetricChart({ k, configs, overall, compare }) {
  const [view, setView] = useState("chart");
  const plotRef = useRef(null);
  const [measured, setMeasured] = useState(PLOT_W);
  // The plot fills the card: measure it and lay the groups out for that width (state is set from the observer's
  // callback only). Without ResizeObserver (jsdom) the Figma width is used.
  useEffect(() => {
    const el = plotRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setMeasured(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [view]);
  const plotW = Math.max(measured, minPlotWidth(METRICS.length, configs.length));
  const values = Object.fromEntries(
    METRICS.map((m) => [m.key, Object.fromEntries(configs.map((c) => [c, overall[c]?.[m.key]]))]),
  );
  const { groups } = groupedBars({
    metrics: METRICS.map((m) => m.key),
    configs,
    values,
    width: plotW,
    height: PLOT_H,
  });
  const labels = Object.fromEntries(METRICS.map((m) => [m.key, m.label]));

  const legend = (
    <ul className={styles.legend} aria-label="Legend">
      {configs.map((c) => (
        <li key={c} className={styles.legendItem}>
          <span className={styles.swatch} data-config={c} aria-hidden="true" />
          {c}
        </li>
      ))}
    </ul>
  );

  const columns = [
    ...METRICS.map((m) => m.label),
    ...(compare ? METRICS.map((m) => `${m.label} vs ${compare.label}`) : []),
  ];
  const rows = configs.map((c) => ({
    key: c,
    label: c,
    cells: [
      ...METRICS.map((m) => formatMetric(m.key, overall[c]?.[m.key])),
      ...(compare ? METRICS.map((m) => compareDelta(overall[c]?.[m.key], compare.overall[c]?.[m.key]).text) : []),
    ],
  }));

  return (
    <ChartCard title={`All metrics at k = ${k}`} legend={legend} view={view} onView={setView} className={styles.card}>
      {view === "chart" ? (
        <div className={styles.plot} ref={plotRef}>
          <svg
            className={styles.svg}
            viewBox={`0 0 ${plotW} ${LABEL_Y + 6}`}
            width={plotW}
            height={LABEL_Y + 6}
            role="img"
            aria-label={summary(k, configs, overall)}
          >
            <g transform={`translate(0 ${TOP})`}>
              {groups.map((g) => (
                <g key={g.metric}>
                  {g.bars.map((b) => (
                    <g key={b.config}>
                      <rect
                        className={styles.bar}
                        data-config={b.config}
                        x={b.x}
                        y={b.y}
                        width={b.width}
                        height={b.height}
                      />
                      <text className={styles.value} x={b.labelX} y={b.labelY} textAnchor="middle">
                        {formatMetric(g.metric, b.value)}
                      </text>
                    </g>
                  ))}
                  <text className={styles.group} x={g.x + g.width / 2} y={LABEL_Y - TOP} textAnchor="middle">
                    {labels[g.metric]}
                  </text>
                </g>
              ))}
            </g>
          </svg>
        </div>
      ) : (
        <ChartTable caption={`All metrics at k = ${k}`} rowHeader="Config" columns={columns} rows={rows} />
      )}
    </ChartCard>
  );
}
