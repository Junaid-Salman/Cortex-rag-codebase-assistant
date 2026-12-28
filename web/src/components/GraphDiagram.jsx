import { layoutGraph } from "../lib/graphLayout.js";
import styles from "./GraphDiagram.module.css";

/**
 * The mini graph card: the symbol in the middle, its callers and callees around it as inline SVG (no chart library).
 * It is a picture; the lists below it carry the same information for keyboard and screen-reader users.
 * @param {{ symbol: string, callers: object[], callees: object[] }} props
 */
export default function GraphDiagram({ symbol, callers, callees }) {
  const { nodes, edges, more, width, height } = layoutGraph({ symbol, callers, callees });
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  return (
    <svg className={styles.card} viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      {edges.map((e) => (
        <line
          key={e.to}
          className={styles.edge}
          x1={byId[e.from].x}
          y1={byId[e.from].y}
          x2={byId[e.to].x}
          y2={byId[e.to].y}
        />
      ))}
      {nodes.map((n) => (
        <g key={n.id}>
          <title>{n.title}</title>
          <circle className={styles[n.kind]} cx={n.x} cy={n.y} r={n.r} />
          <text
            className={n.kind === "center" ? styles.centerLabel : styles.label}
            x={n.x}
            y={n.y + n.r + 11}
            textAnchor="middle"
          >
            {n.label}
          </text>
        </g>
      ))}
      {more > 0 ? (
        <text className={styles.label} x={width - 8} y={height - 6} textAnchor="end">
          +{more} more
        </text>
      ) : null}
    </svg>
  );
}
