/**
 * Syntax colouring rules for the code viewer (S0-2). Figma colours exactly three things, in both themes, all with
 * existing tokens: keywords and Node globals -> `primary-text`, strings -> `accent-text`, everything else (comments
 * included, the design shows none) -> `code-text`.
 */

const BY_EXTENSION = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
};

// The API's `language` is coarse (a .jsx file arrives as "javascript"), so it is only a fallback.
const BY_API_LANGUAGE = { javascript: "javascript", typescript: "typescript", jsx: "jsx", tsx: "tsx" };

/** Prism grammar for a file: from its extension, else the API's `language`, else null (plain text). */
export function grammarFor(path, apiLanguage) {
  const ext = String(path ?? "")
    .split(".")
    .pop()
    ?.toLowerCase();
  return BY_EXTENSION[ext] ?? BY_API_LANGUAGE[apiLanguage] ?? null;
}

// Prism parses these as plain identifiers (`function` / `property-access`), but Figma colours them as keywords.
const NODE_GLOBALS = new Set(["require", "module", "exports"]);

/**
 * Colour class for one Prism token.
 * @param {string[]} types Prism token types (parents included, so text inside a template literal has "template-string")
 * @param {string} content
 * @returns {"keyword" | "string" | "plain"}
 */
export function classifyToken(types, content) {
  if (types.includes("keyword") || types.includes("builtin")) return "keyword";
  if (NODE_GLOBALS.has(content)) return "keyword";
  if (
    (types.includes("string") || types.includes("template-string") || types.includes("char")) &&
    !types.includes("interpolation")
  ) {
    return "string";
  }
  return "plain";
}

/** Above this many lines the file is shown without colours: tokenising a 1 MB file would block the page. */
export const MAX_HIGHLIGHT_LINES = 3000;
