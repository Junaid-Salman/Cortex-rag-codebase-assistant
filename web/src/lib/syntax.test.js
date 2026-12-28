// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { clampRange, clearTagCache, fileCache, symbolCache } from "./codeCache.js";
import { classifyToken, grammarFor } from "./syntax.js";

test("grammar comes from the extension; the API language is only a fallback", () => {
  assert.equal(grammarFor("a/b.jsx", "javascript"), "jsx", ".jsx arrives as javascript but gets jsx");
  assert.equal(grammarFor("a.tsx", "typescript"), "tsx");
  assert.equal(grammarFor("a.ts", null), "typescript");
  for (const ext of ["js", "mjs", "cjs"]) assert.equal(grammarFor(`x.${ext}`, null), "javascript");
  assert.equal(grammarFor("Makefile", "javascript"), "javascript", "no extension: fall back to the API language");
  assert.equal(grammarFor("notes.md", null), null);
  assert.equal(grammarFor("notes.md", "markdown"), null);
});

test("keywords, builtins and the Node globals are 'keyword'; strings 'string'; the rest 'plain'", () => {
  assert.equal(classifyToken(["keyword"], "const"), "keyword");
  assert.equal(classifyToken(["keyword", "control-flow"], "await"), "keyword");
  assert.equal(classifyToken(["builtin"], "Promise"), "keyword");
  assert.equal(classifyToken(["function"], "require"), "keyword");
  assert.equal(classifyToken(["property-access"], "exports"), "keyword");
  assert.equal(classifyToken(["function"], "jwt"), "plain");
  assert.equal(classifyToken(["string"], '"x"'), "string");
  assert.equal(classifyToken(["template-string", "string"], "`"), "string");
  assert.equal(classifyToken(["char"], "'a'"), "string");
  assert.equal(classifyToken(["template-string", "interpolation", "number"], "1"), "plain");
  assert.equal(classifyToken(["comment"], "// hi"), "plain");
  assert.equal(classifyToken(["punctuation"], ";"), "plain");
});

test("clampRange keeps ranges inside the file", () => {
  assert.deepEqual(clampRange(3, 18, 20), [3, 18]);
  assert.deepEqual(clampRange(0, 5, 20), [1, 5]);
  assert.deepEqual(clampRange(18, 999, 20), [18, 20]);
  assert.deepEqual(clampRange(90, 99, 20), [20, 20]);
  assert.deepEqual(clampRange(5, undefined, 20), [5, 5]);
  assert.equal(clampRange(null, null, 20), null);
  assert.equal(clampRange(1, 2, 0), null);
});

test("M1: clearTagCache forgets one tag's files and symbols and leaves other tags alone", () => {
  for (const tag of ["a", "ab", "b"]) {
    fileCache.set(`${tag}\u0000x.js`, { tag });
    symbolCache.set(`${tag}\u0000x.js`, []);
  }
  clearTagCache("a");
  assert.deepEqual(
    [...fileCache.keys()].sort(),
    ["ab\u0000x.js", "b\u0000x.js"],
    "'ab' is not matched by the prefix 'a'",
  );
  assert.deepEqual([...symbolCache.keys()].sort(), ["ab\u0000x.js", "b\u0000x.js"]);
  clearTagCache("nope");
  assert.equal(fileCache.size, 2);
  fileCache.clear();
  symbolCache.clear();
});
