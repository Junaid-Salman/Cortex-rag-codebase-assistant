// Small inline-shaped fixtures for the Lab tests (docs/api.md "Eval data"): the real k=5 numbers for the newest run,
// a slightly different older run, and helpers to build run payloads. Not copies of the committed result files.

export const RUN_LIST = [
  { id: "eval-2026-10-16T11-54-48-975Z", createdAt: "2026-10-16T11:54:48.975Z", repo: "social-network", status: "reviewed", ks: [5, 10], configs: ["naive", "ast", "hybrid", "graph"] },
  { id: "eval-2026-10-15T16-13-49-031Z", createdAt: "2026-10-15T16:13:49.031Z", repo: "social-network", status: "reviewed", ks: [5, 10], configs: ["naive", "ast", "hybrid", "graph"] },
]; // prettier-ignore

const row = (n, hit, recall, precision, mrr) => ({ n, hit, recall, precision, mrr });

/** `GET /eval/runs/:id` payload. `tweak` shifts every recall (to make a compare run differ). */
export function runPayload(
  id,
  { tweak = 0, ks = [5, 10], status = "reviewed", configs = ["naive", "ast", "hybrid", "graph"] } = {},
) {
  const k5 = {
    naive: row(20, 1, 0.825, 0.398, 0.95),
    ast: row(20, 1, 0.8, 0.38, 0.9375),
    graph: row(20, 0.8, 0.76, 0.5, 0.8),
    hybrid: row(20, 1, 0.9875 + tweak, 0.434, 0.9),
  };
  const k10 = {
    naive: row(20, 1, 0.86, 0.3, 0.95),
    ast: row(20, 1, 0.87, 0.3, 0.9375),
    graph: row(20, 0.8, 0.76, 0.5, 0.8),
    hybrid: row(20, 1, 0.99, 0.3, 0.9),
  };
  const pick = (all) => Object.fromEntries(configs.map((c) => [c, all[c]]));
  const byType = (all) => ({
    semantic: Object.fromEntries(configs.map((c) => [c, { ...all[c], n: 8, recall: all[c].recall - 0.1 }])),
    structural: Object.fromEntries(configs.map((c) => [c, { ...all[c], n: 8 }])),
    "cross-file": Object.fromEntries(
      configs.map((c) => [c, { ...all[c], n: 4, recall: Math.max(all[c].recall - 0.3, 0) }]),
    ),
  });
  const summary = { 5: { overall: pick(k5), byType: byType(k5) }, 10: { overall: pick(k10), byType: byType(k10) } };
  for (const k of Object.keys(summary)) if (!ks.includes(Number(k))) delete summary[k];
  return {
    meta: { id, createdAt: id.slice(5, 15) + "T00:00:00.000Z", repo: "social-network", status, ks, configs },
    summary,
    perQuestion: {},
  };
}
