import path from "node:path";

/**
 * Pure queries over `code_graph` rows (shape written by `src/ingest/buildGraph.js`):
 *   function:  { kind, name, file, start_line, end_line }
 *   reference: { kind, name, scope, file, start_line }   (a call/reference site; scope = enclosing function or "<module>")
 *   import:    { kind, file, data: { source } }          (source = the import specifier)
 * No I/O and no imports from `src/api/`, so a future PR reviewer can reuse it.
 *
 * Known limits: the graph is name-based, so same-named functions in different
 * files are conflated (`ambiguous`). `importersOf` resolves relative specifiers
 * to real files, which is stricter than `GraphRetriever`'s basename `includes`
 * heuristic, so the two can disagree about who imports a file.
 */

const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/** @typedef {{ name: string, file: string, startLine: number|null, endLine: number|null }} Symbol */

const toSymbol = (r) => ({ name: r.name, file: r.file, startLine: r.start_line ?? null, endLine: r.end_line ?? null });

/** Every definition of `name` (case-insensitive, like `GraphRetriever`). @returns {Symbol[]} */
export function definitionsOf(rows, name) {
  return rows.filter((r) => r.kind === "function" && same(r.name, name)).map(toSymbol);
}

/** Call/reference sites of `name`. @returns {{ file: string, line: number|null, scope: string|null }[]} */
export function callersOf(rows, name) {
  return rows
    .filter((r) => r.kind === "reference" && same(r.name, name))
    .map((r) => ({ file: r.file, line: r.start_line ?? null, scope: r.scope ?? null }));
}

/**
 * What `name` calls: reference rows whose enclosing scope is `name`, grouped by
 * callee, each joined to the known definitions of the callee (empty for
 * external or built-in calls).
 *
 * @returns {{ name: string, callSites: { file: string, line: number|null }[], definitions: Symbol[] }[]}
 */
export function calleesOf(rows, name) {
  const byCallee = new Map();
  for (const r of rows) {
    if (r.kind !== "reference" || !same(r.scope, name)) continue;
    const key = r.name.toLowerCase();
    if (!byCallee.has(key))
      byCallee.set(key, { name: r.name, callSites: [], definitions: definitionsOf(rows, r.name) });
    byCallee.get(key).callSites.push({ file: r.file, line: r.start_line ?? null });
  }
  return [...byCallee.values()];
}

/** Functions defined in `file` (exact repo-relative path). @returns {Symbol[]} */
export function symbolsInFile(rows, file) {
  return rows.filter((r) => r.kind === "function" && r.file === file).map(toSymbol);
}

const RELATIVE_RE = /^\.{1,2}(\/|$)/;
const EXTENSIONS = ["", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"];

/**
 * Resolve an import specifier written in `fromFile` to a known repo file.
 * Relative specifiers are resolved against the importer's folder, trying the
 * bare path, each extension, then `/index.<ext>`. Bare specifiers (packages)
 * and unresolvable relative ones return null.
 *
 * @param {string} fromFile repo-relative path of the importer
 * @param {string} specifier
 * @param {Set<string>|string[]} knownFiles repo-relative paths seen in the graph
 * @returns {string|null}
 */
export function resolveImport(fromFile, specifier, knownFiles) {
  if (typeof specifier !== "string" || !RELATIVE_RE.test(specifier)) return null;
  const known = knownFiles instanceof Set ? knownFiles : new Set(knownFiles);
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile.replaceAll("\\", "/")), specifier));
  const candidates = [
    ...EXTENSIONS.map((e) => base + e),
    ...EXTENSIONS.slice(1).map((e) => path.posix.join(base, `index${e}`)),
  ];
  return candidates.find((c) => known.has(c)) ?? null;
}

const knownFilesOf = (rows) => new Set(rows.map((r) => r.file).filter(Boolean));

/** Imports written in `file`. @returns {{ specifier: string, resolvedFile: string|null, external: boolean }[]} */
export function importsOf(rows, file) {
  const known = knownFilesOf(rows);
  return rows
    .filter((r) => r.kind === "import" && r.file === file && r.data?.source)
    .map((r) => ({
      specifier: r.data.source,
      resolvedFile: resolveImport(file, r.data.source, known),
      external: !RELATIVE_RE.test(r.data.source),
    }));
}

/** Files that import `file` (resolved, not substring-matched). @returns {{ file: string, specifier: string }[]} */
export function importersOf(rows, file) {
  const known = knownFilesOf(rows);
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    if (r.kind !== "import" || r.file === file || !r.data?.source) continue;
    if (resolveImport(r.file, r.data.source, known) !== file) continue;
    const key = `${r.file}|${r.data.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ file: r.file, specifier: r.data.source });
  }
  return out;
}

/**
 * Everything the graph panel needs for a symbol or a file.
 *
 * @param {object[]} rows
 * @param {{ symbol?: string, file?: string }} target exactly one of the two
 */
export function neighbours(rows, { symbol, file } = {}) {
  if (symbol) {
    const definitions = definitionsOf(rows, symbol);
    return {
      symbol,
      definitions,
      ambiguous: definitions.length > 1,
      callers: callersOf(rows, symbol),
      callees: calleesOf(rows, symbol),
    };
  }
  if (file) {
    return {
      file,
      symbolsInFile: symbolsInFile(rows, file),
      imports: importsOf(rows, file),
      importers: importersOf(rows, file),
    };
  }
  throw new Error("neighbours: pass { symbol } or { file }");
}
