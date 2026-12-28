/**
 * Maps an index job (`src/api/jobs.js`: stage + status) onto the design's step list. Progress is stage-based only
 * (W6, Q22): "Step n of N" and a bar of completed steps, never a percentage.
 *
 * Which step each API stage means:
 *   starting, scanning -> scanning files is active
 *   embedding          -> scanning done, embedding chunks active (embedding and saving happen in one call, so
 *                         "Saving chunks" is never active on its own)
 *   chunks-stored      -> saving done, building the graph active (naive: everything done)
 *   graph-stored, done-naive, done -> everything done
 * A failed or cancelled job marks the step it stopped in as failed or stopped, earlier steps done, later ones pending.
 */

const SCAN = { id: "scan", title: "Scanning files" };
const EMBED = { id: "embed", title: "Embedding chunks" };
const SAVE = { id: "save", title: "Saving chunks" };
const GRAPH = { id: "graph", title: "Building the code graph" };

/** Index of the step the stage is in; `total` means all steps are done. */
function currentIndex(stage, total) {
  switch (stage) {
    case "embedding":
      return 1;
    case "chunks-stored":
      return 3; // saving done; for the naive chunker (3 steps) that is everything
    case "graph-stored":
    case "done-naive":
    case "done":
      return total;
    default:
      return 0; // starting, scanning, anything unknown
  }
}

/**
 * @param {{ chunker?: string, stage?: string, status?: string, stats?: { files?: number, chunks?: number, graphRows?: number } } | null} job
 * @returns {{ steps: { id: string, title: string, detail: string, state: "done" | "active" | "pending" | "failed" | "stopped" }[],
 *   done: number, total: number, label: string }}
 */
export function jobSteps(job) {
  const naive = job?.chunker === "naive";
  const defs = naive ? [SCAN, EMBED, SAVE] : [SCAN, EMBED, SAVE, GRAPH];
  const total = defs.length;
  const status = job?.status ?? "running";
  const cur = status === "succeeded" ? total : Math.min(currentIndex(job?.stage, total), total);
  const stats = job?.stats ?? {};

  const steps = defs.map((def, i) => {
    let state = "pending";
    if (i < cur) state = "done";
    else if (status === "failed" && i === Math.min(cur, total - 1)) state = "failed";
    else if (status === "cancelled" && i === Math.min(cur, total - 1)) state = "stopped";
    else if (status === "running" && i === cur) state = "active";
    // A failed job that had already finished every step died after the last one: mark the last step.
    if (cur >= total && i === total - 1 && (status === "failed" || status === "cancelled")) {
      state = status === "failed" ? "failed" : "stopped";
    }
    return { ...def, state, detail: "" };
  });

  const detail = (id) => {
    if (id === "scan" && Number.isFinite(stats.files)) return `${stats.files} files found`;
    if (id === "embed" && Number.isFinite(stats.chunks)) return `${stats.chunks} chunks · usually the slowest step`;
    if (id === "save" && Number.isFinite(stats.chunks) && cur >= 3) return `${stats.chunks} chunks stored`;
    if (id === "graph" && Number.isFinite(stats.graphRows) && cur >= total) return `${stats.graphRows} graph rows`;
    return "";
  };
  for (const step of steps) step.detail = step.state === "pending" ? "" : detail(step.id);

  const done = steps.filter((s) => s.state === "done").length;
  const position = Math.min(done + (status === "running" && done < total ? 1 : 0), total) || 1;
  return { steps, done, total, label: `Step ${position} of ${total}` };
}
