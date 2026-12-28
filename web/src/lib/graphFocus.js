/**
 * Which symbol a cited chunk belongs to. Retrieval sources carry no symbol field (`src/chain/sources.js`), so the
 * symbol is the one in the file's graph whose line range contains the chunk's first line.
 * @param {{ name: string, startLine: number | null, endLine: number | null }[]} symbols `symbolsInFile`
 * @param {number | null | undefined} line
 * @returns {string | null} the narrowest containing symbol, or null (no line, no ranges, or nothing contains it)
 */
export function symbolContaining(symbols, line) {
  if (!Number.isInteger(line) || !Array.isArray(symbols)) return null;
  let best = null;
  for (const s of symbols) {
    if (!Number.isInteger(s.startLine) || !Number.isInteger(s.endLine)) continue;
    if (line < s.startLine || line > s.endLine) continue;
    if (best === null || s.endLine - s.startLine < best.endLine - best.startLine) best = s;
  }
  return best ? best.name : null;
}

/** Stable key for a focus, so the panel can tell "same request" from "new request". */
export const focusKey = (tag, focus) =>
  focus ? `${tag}\u0000${focus.symbol ?? ""}\u0000${focus.file ?? ""}\u0000${focus.line ?? ""}` : null;
