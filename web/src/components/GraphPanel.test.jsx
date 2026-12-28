import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import GraphPanel from "./GraphPanel.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const SYMBOLS = [
  { name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 },
  { name: "helper", file: "middleware/auth.js", startLine: 20, endLine: 30 },
];
const FILE_GRAPH = {
  tag: "t",
  file: "middleware/auth.js",
  symbolsInFile: SYMBOLS,
  imports: [
    { specifier: "../model/User", resolvedFile: "model/User.js", external: false },
    { specifier: "jsonwebtoken", resolvedFile: null, external: true },
  ],
  importers: [{ file: "routes/postRoutes.js", specifier: "../middleware/auth" }],
  warnings: [],
};
const SYMBOL_GRAPH = {
  tag: "t",
  symbol: "protect",
  definitions: [{ name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 }],
  ambiguous: false,
  callers: [
    { file: "routes/postRoutes.js", line: 9, scope: "router" },
    { file: "routes/commentRoutes.js", line: 7, scope: "router" },
    { file: "routes/postRoutes.js", line: 12, scope: "router" },
  ],
  callees: [
    { name: "verify", callSites: 1, definitions: [] },
    { name: "findUser", callSites: 1, definitions: [{ file: "model/User.js", startLine: 1, endLine: 4 }] },
  ],
  warnings: [],
};

/** Route the graph endpoints by their query string. */
function stub({ file = FILE_GRAPH, symbol = SYMBOL_GRAPH, symbolStatus = 200, fileStatus = 200 } = {}) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      calls.push(url);
      const u = new URL(url, "http://x");
      if (u.searchParams.has("symbol")) return json(symbol, symbolStatus);
      if (u.searchParams.has("file")) return json(file, fileStatus);
      throw new Error(url);
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

async function mount(props) {
  const handlers = { onOpen: vi.fn(), onSymbol: vi.fn(), onSwitch: vi.fn() };
  render(<GraphPanel tag="t" twin={null} {...handlers} {...props} />);
  await act(async () => {});
  return handlers;
}

test("no focus: a hint, and no request", async () => {
  const calls = stub();
  await mount({ focus: null });
  assert.ok(screen.getByText(/Pick a citation/));
  assert.equal(calls.length, 0);
});

test("a cited chunk resolves to the symbol whose range contains its first line", async () => {
  const calls = stub();
  await mount({ focus: { file: "middleware/auth.js", line: 5 } });
  assert.ok(calls.some((u) => u.includes("graph?file=middleware%2Fauth.js")));
  assert.ok(calls.some((u) => u.includes("graph?symbol=protect")));
  assert.ok(screen.getByRole("heading", { name: "protect" }));
  // S0-7: basename + range (never the whole path), full path in the tooltip, range kept in one piece.
  const subtitle = screen.getByTitle("middleware/auth.js");
  assert.equal(subtitle.textContent.replace(/\u00a0/g, " "), "function · auth.js:3-18");
  assert.equal(within(subtitle).getByText("auth.js").textContent, "auth.js");
  assert.equal(within(subtitle).getByText(":3-18").textContent, ":3-18");
});

test("no containing symbol (or no line) falls back to the file view", async () => {
  stub();
  await mount({ focus: { file: "middleware/auth.js", line: 99 } });
  assert.ok(screen.getByText(/file view/));
  assert.ok(screen.getByRole("button", { name: /^helper/ }));
  const imports = screen.getByRole("heading", { name: "Imports · 1" }).parentElement;
  assert.ok(within(imports).getByRole("button", { name: "model/User.js" }), "external imports are left out");
  assert.ok(screen.getByRole("button", { name: "routes/postRoutes.js" }), "importers listed");
});

test("a null line (graph document without a range) also gives the file view", async () => {
  stub();
  await mount({ focus: { file: "middleware/auth.js", line: null } });
  assert.ok(screen.getByText(/file view/));
});

test("file view: clicking a function selects that symbol", async () => {
  stub();
  const { onSymbol } = await mount({ focus: { file: "middleware/auth.js", line: null } });
  fireEvent.click(screen.getByRole("button", { name: /^protect/ }));
  assert.deepEqual(onSymbol.mock.calls, [["protect"]]);
});

test("a symbol focus lists every caller, callee and importer", async () => {
  stub();
  await mount({ focus: { symbol: "protect" } });
  assert.ok(screen.getByRole("heading", { name: "Called by · 2 files" }), "three call sites in two files");
  const callers = screen.getByRole("heading", { name: /Called by/ }).parentElement;
  const rowButtons = within(callers).getAllByRole("button", {
    name: (n) => n.includes("routes/") && !n.startsWith("Show"),
  });
  assert.equal(rowButtons.length, 2, "one row per calling file");
  assert.ok(within(callers).getByText(":9"), "the first call line of postRoutes.js");
  assert.equal(within(callers).queryByText(":12"), null, "the other call site is folded behind +1");
  assert.ok(within(callers).getByRole("button", { name: "Show 1 more call site in routes/postRoutes.js" }));
  const calls = screen.getByRole("heading", { name: "Calls" }).parentElement;
  assert.equal(within(calls).getAllByText(/verify|findUser/).length, 2);
  const importers = screen.getByRole("heading", { name: "Imported by" }).parentElement;
  assert.ok(within(importers).getByRole("button", { name: "routes/postRoutes.js" }));
});

test("a callee without a definition is not clickable; one with a definition selects its symbol", async () => {
  stub();
  const { onSymbol } = await mount({ focus: { symbol: "protect" } });
  const calls = screen.getByRole("heading", { name: "Calls" }).parentElement;
  assert.equal(within(calls).queryByRole("button", { name: "verify" }), null);
  assert.ok(within(calls).getByText("verify"));
  fireEvent.click(screen.getByRole("button", { name: "findUser" }));
  assert.deepEqual(onSymbol.mock.calls, [["findUser"]]);
});

test("clicking a caller or importer opens that file at that line", async () => {
  stub();
  const { onOpen } = await mount({ focus: { symbol: "protect" } });
  fireEvent.click(screen.getAllByRole("button", { name: /routes\/commentRoutes\.js/ })[0]);
  assert.deepEqual(onOpen.mock.calls[0][0], { file: "routes/commentRoutes.js", start: 7, end: 7 });
  fireEvent.click(within(screen.getByRole("heading", { name: "Imported by" }).parentElement).getByRole("button"));
  assert.deepEqual(onOpen.mock.calls[1][0], { file: "routes/postRoutes.js", start: null, end: null });
});

test("same-named functions are listed honestly with the name-based warning", async () => {
  stub({
    symbol: {
      ...SYMBOL_GRAPH,
      ambiguous: true,
      definitions: [
        { name: "protect", file: "a/auth.js", startLine: 3, endLine: 18 },
        { name: "protect", file: "b/auth.js", startLine: null, endLine: null },
      ],
    },
  });
  const { onOpen } = await mount({ focus: { symbol: "protect" } });
  assert.ok(screen.getByText("2 functions are called protect"));
  assert.ok(screen.getByText(/these may be different functions/));
  fireEvent.click(screen.getByRole("button", { name: "a/auth.js:3-18" }));
  assert.deepEqual(onOpen.mock.calls[0][0], { file: "a/auth.js", start: 3, end: 18 });
  assert.ok(screen.getByRole("button", { name: "b/auth.js" }), "null range: no line numbers");
});

test("the diagram shows the symbol and caps neighbours with '+N more'", async () => {
  stub({
    symbol: {
      ...SYMBOL_GRAPH,
      callers: Array.from({ length: 12 }, (_, i) => ({ file: `routes/r${i}.js`, line: i + 1, scope: "s" })),
      callees: [],
    },
  });
  await mount({ focus: { symbol: "protect" } });
  const svg = document.querySelector('svg[width="279"]');
  assert.equal(svg.querySelectorAll("circle").length, 9, "centre + 8 neighbours");
  assert.ok(within(svg).getByText("+4 more"));
  assert.equal(screen.getAllByRole("button", { name: /routes\/r\d+\.js/ }).length, 12, "the lists show all of them");
});

test("NO_GRAPH_ROWS: explanation, and 'Switch to <name>' only when the AST twin exists", async () => {
  const none = { ...FILE_GRAPH, symbolsInFile: [], imports: [], importers: [], warnings: ["NO_GRAPH_ROWS"] };
  stub({ file: none });
  const { onSwitch } = await mount({ tag: "t-naive", twin: "t", focus: { file: "a.js", line: 1 } });
  assert.ok(screen.getByText("No graph for this index"));
  fireEvent.click(screen.getByRole("button", { name: "Switch to t" }));
  assert.deepEqual(onSwitch.mock.calls, [["t"]]);
});

test("NO_GRAPH_ROWS without an AST twin has no switch button", async () => {
  const none = { ...FILE_GRAPH, symbolsInFile: [], warnings: ["NO_GRAPH_ROWS"] };
  stub({ file: none });
  await mount({ tag: "solo-naive", twin: null, focus: { file: "a.js", line: 1 } });
  assert.ok(screen.getByText("No graph for this index"));
  assert.equal(screen.queryByRole("button", { name: /Switch to/ }), null);
});

test("an API error shows Cortex's copy for the code, not the API's message (DI-12)", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json({ error: { code: "UNKNOWN_TAG", message: "No such index.", hint: "Pick another." } }, 404)),
  );
  await mount({ focus: { symbol: "protect" } });
  assert.ok(screen.getByRole("alert"));
  assert.ok(screen.getByText("That index no longer exists"));
  assert.ok(screen.getByText("Pick another repo or index it again."));
  assert.equal(screen.queryByText("No such index."), null);
});

test("a loading placeholder is shown until the graph arrives", async () => {
  let release;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise((resolve) => (release = () => resolve(json(SYMBOL_GRAPH))))),
  );
  render(<GraphPanel tag="t" focus={{ symbol: "protect" }} onOpen={vi.fn()} onSymbol={vi.fn()} />);
  assert.ok(screen.getByLabelText("Loading the graph"));
  await act(async () => {
    release();
  });
});

test("a new focus replaces the old one without showing stale data", async () => {
  stub();
  const handlers = { onOpen: vi.fn(), onSymbol: vi.fn() };
  const view = render(<GraphPanel tag="t" focus={{ symbol: "protect" }} {...handlers} />);
  await act(async () => {});
  assert.ok(screen.getByRole("heading", { name: "protect" }));
  view.rerender(<GraphPanel tag="t" focus={{ symbol: "other" }} {...handlers} />);
  assert.ok(screen.getByLabelText("Loading the graph"));
  await act(async () => {});
});

test("S0-6: many call sites in one file are one row with '+N', expandable, each line opening that line", async () => {
  const sites = [9, 12, 15, 40, 41].map((line) => ({ file: "routes/postRoutes.js", line, scope: "router" }));
  stub({
    symbol: {
      ...SYMBOL_GRAPH,
      callers: [...sites, { file: "routes/likeRoutes.js", line: 6, scope: "router" }],
    },
  });
  const { onOpen } = await mount({ focus: { symbol: "protect" } });
  const callers = screen.getByRole("heading", { name: "Called by · 2 files" }).parentElement;
  assert.equal(within(callers).getAllByRole("listitem").length >= 2, true);
  const toggle = within(callers).getByRole("button", { name: "Show 4 more call sites in routes/postRoutes.js" });
  assert.equal(toggle.textContent, "+4");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  fireEvent.click(toggle);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  for (const line of [":12", ":15", ":40", ":41"]) assert.ok(within(callers).getByText(line), line);
  fireEvent.click(within(callers).getByRole("button", { name: ":40" }));
  assert.deepEqual(onOpen.mock.calls.at(-1)[0], { file: "routes/postRoutes.js", start: 40, end: 40 });
  fireEvent.click(within(callers).getByRole("button", { name: /^routes\/postRoutes\.js/ }));
  assert.deepEqual(onOpen.mock.calls.at(-1)[0], { file: "routes/postRoutes.js", start: 9, end: 9 });
  assert.equal(
    within(callers).queryByRole("button", { name: /likeRoutes.*more call/ }),
    null,
    "a single site has no +N",
  );
  fireEvent.click(toggle);
  assert.equal(within(callers).queryByText(":41"), null);
});
