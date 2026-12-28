/**
 * Deterministic layout for the mini graph card: the focused symbol in the centre, up to 8 neighbours (callers first,
 * then callees) on an ellipse around it. Pure: the same input always gives the same coordinates.
 *
 * @typedef {{ id: string, label: string, title: string, kind: "center" | "caller" | "callee", x: number, y: number, r: number }} GraphNode
 */

export const GRAPH_WIDTH = 279;
export const GRAPH_HEIGHT = 150;
export const MAX_NEIGHBOURS = 8;
const CENTER_R = 14; // 28 px node
const NEIGHBOUR_R = 8; // 16 px nodes
const MAX_LABEL = 14;

const round = (n) => Math.round(n * 100) / 100;
const basename = (path) =>
  String(path)
    .split("/")
    .pop()
    .replace(/\.[^.]+$/, "");

/** Shorten long labels with an ellipsis; the full text stays available as `title`. */
const short = (text) => (text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text);

/**
 * @param {{ symbol: string, callers?: { file: string }[], callees?: { name: string }[] }} input
 * @returns {{ nodes: GraphNode[], edges: { from: string, to: string }[], more: number, width: number, height: number }}
 */
export function layoutGraph({ symbol, callers = [], callees = [] }) {
  const cx = GRAPH_WIDTH / 2;
  const cy = GRAPH_HEIGHT / 2;

  // One node per calling file (several call sites in a file are one neighbour) and per distinct callee name.
  const seen = new Set();
  const neighbours = [];
  for (const c of callers) {
    const id = `caller:${c.file}`;
    if (seen.has(id)) continue;
    seen.add(id);
    neighbours.push({ id, label: basename(c.file), title: c.file, kind: "caller" });
  }
  for (const c of callees) {
    const id = `callee:${c.name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    neighbours.push({ id, label: c.name, title: c.name, kind: "callee" });
  }

  const shown = neighbours.slice(0, MAX_NEIGHBOURS);
  const rx = GRAPH_WIDTH / 2 - 44;
  const ry = GRAPH_HEIGHT / 2 - 32;
  const nodes = [{ id: "center", label: short(symbol), title: symbol, kind: "center", x: cx, y: cy, r: CENTER_R }];
  shown.forEach((n, i) => {
    // Offset by half a step so four neighbours sit in the corners, as in the design.
    const angle = -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / shown.length;
    nodes.push({
      ...n,
      label: short(n.label),
      x: round(cx + rx * Math.cos(angle)),
      y: round(cy + ry * Math.sin(angle)),
      r: NEIGHBOUR_R,
    });
  });

  return {
    nodes,
    edges: shown.map((n) => ({ from: "center", to: n.id })),
    more: neighbours.length - shown.length,
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
  };
}
