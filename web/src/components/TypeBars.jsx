import { useState } from "react";
import { typeBars } from "../lib/chartLayout.js";
import { compareDelta, formatMetric } from "../lib/labData.js";
import ChartCard from "./ChartCard.jsx";
import ChartTable from "./ChartTable.jsx";
import styles from "./TypeBars.module.css";

const TRACK_W = 220;
const TRACK_H = 8;
const NAME_W = 52;
const ROW_H = 15;
const ROW_GAP = 0;
const HEAD_H = 18; // type header line
const GROUP_GAP = 12;
const VALUE_X = NAME_W + 8 + TRACK_W + 8;

/**
 * "Recall by question type": per type a row per config, the bar is `recall * 220` wide on a `surface-2` track and the
 * number is always printed (the fill is never the only cue). Inline SVG with a table view; `byType[type][config].n`
 * gives the "semantic · 8" header.
 * @param {{ types: string[], configs: string[], byType: Record<string, Record<string, { n?: number, recall?: number }>>,
 *   compare?: { label: string, byType: Record<string, Record<string, { recall?: number }>> } | null }} props
 */
export default function TypeBars({ types, configs, byType, compare }) {
  const [view, setView] = useState("chart");
  const values = Object.fromEntries(
    types.map((t) => [t, Object.fromEntries(configs.map((c) => [c, byType[t]?.[c]?.recall]))]),
  );
  const groups = typeBars({ types, configs, values, trackWidth: TRACK_W });
  const count = (t) => Object.values(byType[t] ?? {}).find((r) => typeof r?.n === "number")?.n;
  const head = (t) => (count(t) === undefined ? t : `${t} · ${count(t)}`);

  const sizes = groups.map((g) => HEAD_H + g.rows.length * (ROW_H + ROW_GAP) + GROUP_GAP);
  const placed = groups.map((g, i) => ({ ...g, top: sizes.slice(0, i).reduce((a, b) => a + b, 0) }));
  const height = Math.max(sizes.reduce((a, b) => a + b, 0) - GROUP_GAP, 0);

  const summary = `Recall by question type: ${groups
    .map(
      (g) =>
        `${head(g.type)}: ${g.rows.map((r) => `${r.config} ${formatMetric("recall", r.value)}`).join(", ") || "no data"}`,
    )
    .join("; ")}`;

  const columns = [...configs, ...(compare ? configs.map((c) => `${c} vs ${compare.label}`) : [])];
  const rows = types.map((t) => ({
    key: t,
    label: head(t),
    cells: [
      ...configs.map((c) => formatMetric("recall", byType[t]?.[c]?.recall)),
      ...(compare ? configs.map((c) => compareDelta(byType[t]?.[c]?.recall, compare.byType[t]?.[c]?.recall).text) : []),
    ],
  }));

  return (
    <ChartCard title="Recall by question type" view={view} onView={setView} className={styles.card}>
      {view === "chart" ? (
        <svg
          className={styles.svg}
          viewBox={`0 0 ${VALUE_X + 40} ${height}`}
          width={VALUE_X + 40}
          height={height}
          role="img"
          aria-label={summary}
        >
          {placed.map((g) => (
            <g key={g.type} transform={`translate(0 ${g.top})`}>
              <text className={styles.head} x={0} y={12}>
                {head(g.type)}
              </text>
              {g.rows.map((r, i) => {
                const rowY = HEAD_H + i * (ROW_H + ROW_GAP);
                const mid = rowY + ROW_H / 2;
                return (
                  <g key={r.config}>
                    <text className={styles.name} x={0} y={mid + 4}>
                      {r.config}
                    </text>
                    <rect
                      className={styles.track}
                      x={NAME_W + 8}
                      y={mid - TRACK_H / 2}
                      width={TRACK_W}
                      height={TRACK_H}
                      rx="4"
                    />
                    <rect
                      className={styles.fill}
                      data-config={r.config}
                      x={NAME_W + 8}
                      y={mid - TRACK_H / 2}
                      width={r.width}
                      height={TRACK_H}
                      rx="4"
                    />
                    <text className={styles.value} x={VALUE_X} y={mid + 4}>
                      {formatMetric("recall", r.value)}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      ) : (
        <ChartTable caption="Recall by question type" rowHeader="Type" columns={columns} rows={rows} />
      )}
    </ChartCard>
  );
}
