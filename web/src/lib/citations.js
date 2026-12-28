/**
 * Citation chips and the check banner, built from `done.citationCheck` (the output of `analyzeAnswer`, rendered here,
 * never recomputed) and from the retrieval sources.
 *
 * @typedef {{ key: string, file: string, start: number | null, end: number | null, label: string, title: string,
 *   warning: boolean, problem: "nonexistent" | "ungrounded" | "invalid-lines" | null, openable: boolean }} Chip
 */

const basename = (path) => String(path).split("/").pop();
const range = (a, b) => (a === b ? `${a}` : `${a}-${b}`);
const MAX_FALLBACK_CHIPS = 8;

/**
 * One chip per cited file range, labelled `basename:a-b` (full path in `title`). Failing citations are flagged:
 * a file that does not exist or was not in the retrieved context, or a line range outside what the model was shown.
 * With no citation check (no folder attached) chips come from the retrieval sources instead.
 * @param {{ citationCheck: object | null, sources?: object[] }} input
 * @returns {Chip[]}
 */
export function buildChips({ citationCheck, sources = [] }) {
  const chips = [];
  const seen = new Set();
  const add = (chip) => {
    if (seen.has(chip.key)) return;
    seen.add(chip.key);
    chips.push(chip);
  };

  if (!citationCheck) {
    for (const source of sources) {
      if (typeof source?.source !== "string") continue;
      const hasRange = Number.isInteger(source.startLine) && Number.isInteger(source.endLine);
      const start = hasRange ? source.startLine : null;
      const end = hasRange ? source.endLine : null;
      add({
        key: `${source.source}:${start}-${end}`,
        file: source.source,
        start,
        end,
        label: hasRange ? `${basename(source.source)}:${range(start, end)}` : basename(source.source),
        title: source.source,
        warning: false,
        problem: null,
        openable: true,
      });
      if (chips.length >= MAX_FALLBACK_CHIPS) break;
    }
    return chips;
  }

  for (const file of citationCheck.files ?? []) {
    const path = file.resolved ?? file.token;
    const fileProblem = file.resolved === null ? "nonexistent" : file.grounded ? null : "ungrounded";
    const cites = (citationCheck.lineCites ?? []).filter((c) => c.file === path);
    if (cites.length === 0) {
      add({
        key: path,
        file: path,
        start: null,
        end: null,
        label: basename(path),
        title: path,
        warning: fileProblem !== null,
        problem: fileProblem,
        openable: file.resolved !== null,
      });
      continue;
    }
    for (const cite of cites) {
      const problem = fileProblem ?? (cite.valid ? null : "invalid-lines");
      add({
        key: `${path}:${cite.a}-${cite.b}`,
        file: path,
        start: cite.a,
        end: cite.b,
        label: `${basename(path)}:${range(cite.a, cite.b)}`,
        title: path,
        warning: problem !== null,
        problem,
        openable: file.resolved !== null,
      });
    }
  }
  return chips;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The bar under the answer. `variant` is "success", "warning", "danger", "neutral" (nothing cited) or "none" (no
 * check available). Worst problem first: missing files, then files outside the context, then line ranges outside it.
 * @param {object | null} citationCheck
 * @returns {{ variant: "success" | "warning" | "danger" | "neutral" | "none", text: string }}
 */
export function summarizeCheck(citationCheck) {
  if (!citationCheck) return { variant: "none", text: "" };
  const count = buildChips({ citationCheck }).length;
  if (count === 0) return { variant: "neutral", text: "This answer doesn't cite any files." };
  const missing = citationCheck.nonexistentFiles ?? [];
  if (missing.length > 0) {
    return {
      variant: "danger",
      text: `${plural(missing.length, "cited file doesn't", "cited files don't")} exist in this repo: ${missing.join(", ")}`,
    };
  }
  const ungrounded = citationCheck.ungroundedFiles ?? [];
  if (ungrounded.length > 0) {
    return {
      variant: "warning",
      text: `${plural(ungrounded.length, "cited file was", "cited files were")} outside the code the answer was based on: ${ungrounded.join(", ")}`,
    };
  }
  const invalid = citationCheck.invalidLineCites ?? [];
  if (invalid.length > 0) {
    return {
      variant: "warning",
      text: `${plural(invalid.length, "cited line range falls", "cited line ranges fall")} outside the code the model was shown`,
    };
  }
  return {
    variant: "success",
    text:
      count === 1
        ? "The citation points to code the answer was based on"
        : `All ${count} citations point to code the answer was based on`,
  };
}
