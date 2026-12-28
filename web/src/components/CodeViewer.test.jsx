import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { clearCodeCache, clearTagCache } from "../lib/codeCache.js";
import CodeViewer from "./CodeViewer.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const err = (code, status, extra = {}) =>
  json({ error: { code, message: `${code} message`, hint: null, ...extra } }, status);

const fileBody = (path, texts, extra = {}) => ({
  path,
  language: "javascript",
  totalLines: texts.length,
  startLine: 1,
  endLine: texts.length,
  lines: texts.map((text, i) => ({ n: i + 1, text })),
  stale: null,
  indexedAt: null,
  ...extra,
});

const AUTH = [
  'const jwt = require("jsonwebtoken");',
  'const User = require("../model/User");',
  "const protect = async (req, res, next) => {",
  "  let token;",
  "  next();",
  "};",
  "module.exports = { protect };",
];

/** Stub the two calls the viewer makes. `files[path]` is a Response factory; graph answers `symbols`. */
function stub({ files = {}, symbols = [] } = {}) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      calls.push(url);
      const u = new URL(url, "http://x");
      if (u.pathname.endsWith("/file")) return files[u.searchParams.get("path")]?.() ?? err("NOT_FOUND", 404);
      if (u.pathname.endsWith("/graph")) return json({ symbolsInFile: symbols });
      throw new Error(url);
    }),
  );
  return calls;
}

const flush = () => act(async () => {});
async function mount(selection, props = {}) {
  const view = render(<CodeViewer tag="t" selection={selection} {...props} />);
  await flush();
  return view;
}
const rows = () => [...document.querySelectorAll("[data-line]")];
const cited = () =>
  rows()
    .filter((r) => r.dataset.cited === "true")
    .map((r) => Number(r.dataset.line));
const kinds = (kind) => [...document.querySelectorAll(`[class*="${kind}"]`)].map((n) => n.textContent);

beforeEach(() => clearCodeCache());
afterEach(() => vi.unstubAllGlobals());

test("nothing selected: the pick prompt, with Browse files when offered", async () => {
  const onBrowse = vi.fn();
  stub();
  await mount(null, { onBrowse });
  assert.ok(screen.getByText("Pick a citation or a source to see the code."));
  fireEvent.click(screen.getByRole("button", { name: "Browse files" }));
  assert.equal(onBrowse.mock.calls.length, 1);
});

test("shows a loading skeleton, then the file with line numbers and the cited range highlighted", async () => {
  stub({ files: { "middleware/auth.js": () => json(fileBody("middleware/auth.js", AUTH)) } });
  render(<CodeViewer tag="t" selection={{ file: "middleware/auth.js", start: 3, end: 6 }} />);
  assert.ok(screen.getByLabelText("Loading the file"));
  await flush();
  assert.equal(rows().length, AUTH.length);
  assert.deepEqual(cited(), [3, 4, 5, 6]);
  assert.ok(screen.getByText("lines 3-6 cited"));
  assert.ok(screen.getByText("Showing lines 3-6"));
  assert.ok(screen.getByText("Tip: click a function name to open it in the graph"));
});

test("several cited ranges for one file are all highlighted", async () => {
  stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  await mount({
    file: "a.js",
    start: 3,
    end: 3,
    ranges: [
      { start: 1, end: 1 },
      { start: 3, end: 3 },
      { start: 7, end: 7 },
    ],
  });
  assert.deepEqual(cited(), [1, 3, 7]);
});

test("a range past the end of the file is clamped to it", async () => {
  stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  await mount({ file: "a.js", start: 5, end: 900 });
  assert.deepEqual(cited(), [5, 6, 7]);
  assert.ok(screen.getByText("lines 5-7 cited"));
});

test("a graph entry with no range opens the whole file with no highlight", async () => {
  stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  await mount({ file: "a.js", start: null, end: null });
  assert.deepEqual(cited(), []);
  assert.ok(screen.getByText("whole file"));
  assert.ok(screen.getByText("Showing the whole file"));
});

test("the cited range is scrolled into view", async () => {
  const spy = vi.spyOn(Element.prototype, "scrollIntoView");
  stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  await mount({ file: "a.js", start: 5, end: 6 });
  const target = spy.mock.contexts.at(-1);
  assert.equal(target.dataset.line, "5");
  spy.mockRestore();
});

test("the stale banner shows only for stale: true", async () => {
  stub({
    files: {
      "stale.js": () => json(fileBody("stale.js", AUTH, { stale: true })),
      "fresh.js": () => json(fileBody("fresh.js", AUTH, { stale: false })),
      "unknown.js": () => json(fileBody("unknown.js", AUTH, { stale: null })),
    },
  });
  const view = await mount({ file: "stale.js", start: 1, end: 1 });
  assert.ok(screen.getByText("This file changed after it was indexed"));
  view.rerender(<CodeViewer tag="t" selection={{ file: "fresh.js", start: 1, end: 1 }} />);
  await flush();
  assert.equal(screen.queryByText("This file changed after it was indexed"), null);
  view.rerender(<CodeViewer tag="t" selection={{ file: "unknown.js", start: 1, end: 1 }} />);
  await flush();
  assert.equal(screen.queryByText("This file changed after it was indexed"), null);
});

test("NO_REPO_ROOT offers to attach the folder", async () => {
  const onAttach = vi.fn();
  stub({ files: { "a.js": () => err("NO_REPO_ROOT", 409) } });
  await mount({ file: "a.js", start: 1, end: 2 }, { onAttach });
  assert.ok(screen.getByText("Attach the folder to see the code"));
  fireEvent.click(screen.getByRole("button", { name: "Attach folder" }));
  assert.equal(onAttach.mock.calls.length, 1);
});

test("FILE_TOO_LARGE, BAD_PATH and NOT_FOUND each get their own card with the API hint", async () => {
  stub({
    files: {
      "big.js": () => err("FILE_TOO_LARGE", 413, { hint: "Open it in your editor." }),
      "bad.js": () => err("BAD_PATH", 400, { hint: "Outside the repo root." }),
      "gone.js": () => err("NOT_FOUND", 404),
    },
  });
  const view = await mount({ file: "big.js", start: null, end: null });
  assert.ok(screen.getByText("This file is too large to show"));
  assert.ok(screen.getByText("Open it in your editor."));
  view.rerender(<CodeViewer tag="t" selection={{ file: "bad.js", start: null, end: null }} />);
  await flush();
  assert.ok(screen.getByText("Cortex can't open this path"));
  assert.ok(screen.getByText("Outside the repo root."));
  view.rerender(<CodeViewer tag="t" selection={{ file: "gone.js", start: null, end: null }} />);
  await flush();
  assert.ok(screen.getByText("This file no longer exists"));
});

test("a file is fetched once per tag and path", async () => {
  const calls = stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  const view = await mount({ file: "a.js", start: 1, end: 1 });
  view.unmount();
  await mount({ file: "a.js", start: 2, end: 2 });
  assert.equal(calls.filter((u) => u.includes("/file")).length, 1);
});

test("the three token colours: keywords and Node globals, strings, everything else", async () => {
  stub({ files: { "a.js": () => json(fileBody("a.js", AUTH)) } });
  await mount({ file: "a.js", start: 1, end: 1 });
  const keyword = kinds("keyword");
  const string = kinds("string");
  for (const word of ["const", "require", "async", "module", "exports"]) assert.ok(keyword.includes(word), word);
  assert.ok(string.includes('"jsonwebtoken"'));
  assert.ok(!keyword.includes("jwt") && !string.includes("jwt"));
  assert.ok(kinds("plain").some((t) => t.includes("jwt")));
});

test("a .jsx file served with language javascript is highlighted with the jsx grammar", async () => {
  // In the jsx grammar the apostrophes in tag text are plain text; the plain javascript grammar would read
  // `'s a dog'` as a string.
  const text = "const a = <p>it's a dog's</p>;";
  stub({ files: { "App.jsx": () => json(fileBody("App.jsx", [text], { language: "javascript" })) } });
  await mount({ file: "App.jsx", start: 1, end: 1 });
  assert.equal(kinds("string").length, 0);
});

test("the same line in a .js file does show a string, proving the grammar choice matters", async () => {
  stub({ files: { "App.js": () => json(fileBody("App.js", ["const a = <p>it's a dog's</p>;"])) } });
  await mount({ file: "App.js", start: 1, end: 1 });
  assert.ok(kinds("string").length > 0);
});

test("an unknown extension renders as plain text with no token colours", async () => {
  stub({ files: { "notes.md": () => json(fileBody("notes.md", ['const x = "s";'], { language: "markdown" })) } });
  await mount({ file: "notes.md", start: 1, end: 1 });
  assert.equal(kinds("keyword").length, 0);
  assert.equal(kinds("string").length, 0);
  assert.equal(document.querySelector("[data-line]").textContent, '1const x = "s";');
});

test("code is rendered as text: a line with <script> and HTML creates no elements", async () => {
  const evil = '<script>window.__pwned = true</script><img src=x onerror="window.__pwned=true">';
  stub({ files: { "x.js": () => json(fileBody("x.js", [evil])) }, symbols: [] });
  await mount({ file: "x.js", start: 1, end: 1 });
  assert.equal(document.querySelector("script"), null);
  assert.equal(document.querySelector("img"), null);
  assert.ok(document.querySelector("[data-line]").textContent.includes(evil));
  assert.equal(window.__pwned, undefined);
  // Same through the unhighlighted path.
  clearCodeCache();
  stub({ files: { "x.txt": () => json(fileBody("x.txt", [evil])) } });
  await mount({ file: "x.txt", start: 1, end: 1 });
  assert.equal(document.querySelector("script"), null);
});

test("function names the graph knows are keyboard-reachable buttons that report their name", async () => {
  const onSymbolSelect = vi.fn();
  stub({
    files: { "a.js": () => json(fileBody("a.js", AUTH)) },
    symbols: [{ name: "protect", file: "a.js", startLine: 3, endLine: 6 }],
  });
  await mount({ file: "a.js", start: 3, end: 6 }, { onSymbolSelect });
  const button = screen.getByRole("button", { name: "Open protect in the graph" });
  assert.equal(button.textContent, "protect");
  fireEvent.click(button);
  assert.deepEqual(onSymbolSelect.mock.calls, [["protect"]]);
});

test("a failing graph lookup leaves plain code, no buttons", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => (url.includes("/file") ? json(fileBody("a.js", AUTH)) : err("UNKNOWN_TAG", 404))),
  );
  await mount({ file: "a.js", start: 3, end: 3 });
  assert.equal(screen.queryByRole("button", { name: /in the graph/ }), null);
  assert.equal(rows().length, AUTH.length);
});

test("M1: after clearTagCache the same file is fetched again (new text, new stale flag)", async () => {
  let version = 1;
  const calls = stub({
    files: { "a.js": () => json(fileBody("a.js", [`version ${version}`], { stale: version === 2 })) },
  });
  const view = await mount({ file: "a.js", start: 1, end: 1 });
  assert.match(document.querySelector("[data-line]").textContent, /version 1/);
  view.unmount();
  version = 2;
  clearTagCache("t");
  await mount({ file: "a.js", start: 1, end: 1 });
  assert.match(document.querySelector("[data-line]").textContent, /version 2/);
  assert.ok(screen.getByText("This file changed after it was indexed"));
  assert.equal(calls.filter((u) => u.includes("/file")).length, 2);
});

test("DI-12 (7): when the tokenizer's line count differs from the API's, rows fall back to plain text with the right numbers", async () => {
  // A lone \r inside a line makes Prism start a new token line, so tokens.length !== lines.length.
  const texts = ["const a = 1;", "x\ry", "const b = 2;"];
  stub({ files: { "a.js": () => json(fileBody("a.js", texts)) } });
  await mount({ file: "a.js", start: null, end: null });
  const shown = rows();
  assert.equal(shown.length, 3);
  assert.deepEqual(
    shown.map((r) => r.querySelector("[aria-hidden]").textContent),
    ["1", "2", "3"],
  );
  // Plain rows carry the API's text untouched, so row 3 is not paired with a shifted token line.
  assert.equal(shown[2].textContent, "3const b = 2;");
  assert.equal(shown[1].textContent, "2x\ry");
});
