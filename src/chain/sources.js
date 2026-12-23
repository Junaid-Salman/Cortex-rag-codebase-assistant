import { distinctFiles } from "../eval/metrics.js";

const PREVIEW_CHARS = 160;
const KEY_TEXT_CHARS = 200;

/**
 * Identity of a retrieved document, stable across separate retriever runs
 * (the same query yields equal docs from the vector, graph and hybrid runs).
 *
 * @param {import("@langchain/core/documents").Document} doc
 */
export function docKey(doc) {
  const m = doc.metadata ?? {};
  return [m.source ?? "", m.startLine ?? "", m.endLine ?? "", (doc.pageContent ?? "").slice(0, KEY_TEXT_CHARS)].join(
    "|",
  );
}

/**
 * The saved-answer context shape (`generateAnswers.js` writes it and
 * `analyzeAnswer` / `allowedRanges` read it).
 *
 * @param {import("@langchain/core/documents").Document[]} docs
 * @returns {{ source: string, startLine: number|null, endLine: number|null, files: string[]|null, text: string }[]}
 */
export function serializeContext(docs) {
  return docs.map((d) => ({
    source: d.metadata.source,
    startLine: d.metadata.startLine ?? null,
    endLine: d.metadata.endLine ?? null,
    files: d.metadata.files ?? null,
    text: d.pageContent,
  }));
}

/**
 * Say which retriever(s) found each document of the hybrid result, and at
 * what rank in that retriever's own list (1-based; null when absent).
 * `surfacedFiles` expands graph documents via `metadata.files`, the same rule
 * the eval uses (`distinctFiles`).
 *
 * @param {{ hybrid: import("@langchain/core/documents").Document[], vector: import("@langchain/core/documents").Document[], graph: import("@langchain/core/documents").Document[] }} runs
 */
export function attributeSources({ hybrid, vector, graph }) {
  const rankIn = (list) => {
    const ranks = new Map();
    list.forEach((d, i) => {
      const key = docKey(d);
      if (!ranks.has(key)) ranks.set(key, i + 1);
    });
    return ranks;
  };
  const vectorRanks = rankIn(vector);
  const graphRanks = rankIn(graph);

  return hybrid.map((doc, i) => {
    const key = docKey(doc);
    const vectorRank = vectorRanks.get(key) ?? null;
    const graphRank = graphRanks.get(key) ?? null;
    const m = doc.metadata ?? {};
    return {
      rank: i + 1,
      source: m.source,
      startLine: m.startLine ?? null,
      endLine: m.endLine ?? null,
      location: m.location ?? "",
      files: m.files ?? null,
      surfacedFiles: distinctFiles([doc]),
      retrievers: [vectorRank ? "vector" : null, graphRank ? "graph" : null].filter(Boolean),
      vectorRank,
      graphRank,
      // Graph documents carry `metadata.files`; chunk documents do not.
      kind: Array.isArray(m.files) ? "graph" : "chunk",
      preview: doc.pageContent.slice(0, PREVIEW_CHARS),
      text: doc.pageContent,
    };
  });
}
