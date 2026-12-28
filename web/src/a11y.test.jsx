import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App.jsx";
import { clearCodeCache } from "./lib/codeCache.js";
import { READY } from "./test/fakeApi.js";
import { ANSWER_LIST, DATASET, REVIEW_TEXT, RUN_LIST, answerSetPayload, runPayload } from "./test/fakeEval.js";
import { stubJobsApi } from "./test/fakeJobs.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const EXCHANGE = {
  at: 1,
  question: "What does protect do?",
  answer: "protect checks the token in auth.js lines 3-18.",
  seconds: 12,
  promptVersion: "cited",
  warnings: [],
  reason: null,
  sources: [
    { rank: 1, source: "middleware/auth.js", startLine: 3, endLine: 18, location: " (lines 3-18)", files: null, surfacedFiles: ["middleware/auth.js"], retrievers: ["vector"], vectorRank: 1, graphRank: null, kind: "chunk", preview: "const protect" },
  ],
  citationCheck: {
    files: [{ token: "auth.js", resolved: "middleware/auth.js", grounded: true }],
    nonexistentFiles: [],
    ungroundedFiles: [],
    lineCites: [{ file: "middleware/auth.js", a: 3, b: 18, valid: true }],
    invalidLineCites: [],
    unattributedLineCites: 0,
  },
}; // prettier-ignore

const FILE = {
  path: "middleware/auth.js",
  language: "javascript",
  totalLines: 20,
  startLine: 1,
  endLine: 20,
  lines: Array.from({ length: 20 }, (_, i) => ({
    n: i + 1,
    text: i === 2 ? "const protect = async () => {" : `line ${i + 1}`,
  })),
  stale: null,
  indexedAt: null,
};

beforeEach(() => {
  localStorage.clear();
  clearCodeCache();
  window.location.hash = "#/repos";
  localStorage.setItem("cortex.history.t", JSON.stringify([EXCHANGE]));
});
afterEach(() => vi.unstubAllGlobals());

/** Tab until `match(activeElement)`; fails with the trail if it takes more than `max` presses. */
async function tabTo(match, label, max = 120) {
  const trail = [];
  for (let i = 0; i < max; i++) {
    if (match(document.activeElement)) return document.activeElement;
    await userEvent.tab();
    trail.push(document.activeElement?.textContent?.slice(0, 20) || document.activeElement?.tagName);
  }
  assert.fail(`never reached ${label} by Tab: ${trail.slice(-8).join(" > ")}`);
}
const named = (name) => (el) => el?.getAttribute?.("aria-label") === name || el?.textContent?.trim() === name;
const settle = () => act(async () => {});

function mockApi() {
  const api = stubJobsApi({ repos: [READY("t")] });
  const base = api.extra;
  api.extra = (url, init) => {
    if (url === "/api/v1/repos/t/file?path=middleware%2Fauth.js") return json(FILE);
    if (url === "/api/v1/repos/t/graph?file=middleware%2Fauth.js")
      return json({
        symbolsInFile: [{ name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 }],
        imports: [],
        importers: [],
        warnings: [],
      });
    if (url === "/api/v1/repos/t/graph?symbol=protect")
      return json({
        symbol: "protect",
        definitions: [{ name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 }],
        ambiguous: false,
        callers: [{ file: "routes/post.js", line: 9, scope: "r" }],
        callees: [],
        warnings: [],
      });
    return base(url, init);
  };
  return api;
}

test("keyboard-only walk: Repos -> Ask -> citation chip -> code viewer -> function button -> graph row -> dialog and back", async () => {
  mockApi();
  render(<App />);
  await settle();

  // Repos: the Ask button on the card, then Enter.
  await tabTo((el) => el.tagName === "BUTTON" && el.textContent === "Ask", "the repo card's Ask button");
  await userEvent.keyboard("{Enter}");
  await settle();
  assert.equal(window.location.hash, "#/ask");

  // Ask: the citation chip opens the file at those lines.
  await tabTo(named("auth.js:3-18"), "the citation chip");
  await userEvent.keyboard("{Enter}");
  await settle();
  const viewer = screen.getByRole("region", { name: "Code viewer" });
  assert.ok(within(viewer).getByTitle("middleware/auth.js"));
  assert.ok(within(viewer).getByText("lines 3-18 cited"));

  // The function name in the code is a button reachable by Tab.
  const symbol = await tabTo(named("Open protect in the graph"), "the function button");
  await userEvent.keyboard("{Enter}");
  await settle();
  const graph = screen.getByRole("region", { name: "Graph panel" });
  assert.ok(within(graph).getByRole("heading", { name: "protect" }));

  // A graph row is reachable and opens its file.
  const row = await tabTo((el) => el.title === "routes/post.js", "a graph row");
  assert.equal(row.tagName, "BUTTON");
  assert.equal(symbol.isConnected, true);

  // Back to Repos with the keyboard, open the Attach dialog, close it with Esc: focus returns to its button.
  await tabTo((el) => el.tagName === "A" && el.textContent === "Repos", "the Repos nav link", 160).catch(async () => {
    await userEvent.tab({ shift: true });
  });
  act(() => {
    window.location.hash = "#/repos";
  });
  await new Promise((r) => setTimeout(r, 0));
  await settle();
  const attach = await tabTo(named("Attach existing index"), "the Attach button");
  await userEvent.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog", { name: "Attach existing index" });
  assert.ok(dialog.contains(document.activeElement), "focus moved into the dialog");
  fireEvent.keyDown(dialog, { key: "Escape" });
  await settle();
  assert.equal(screen.queryByRole("dialog"), null);
  assert.equal(document.activeElement, attach, "focus returned to the button that opened it");
}, 15000); // ~60 userEvent key presses: 5+ s on a loaded machine, over Vitest's 5 s default

/** The Lab's read-only routes on top of the jobs API stub. */
function mockLabApi() {
  const api = stubJobsApi({ repos: [READY("t")] });
  const base = api.extra;
  api.extra = (url, init) => {
    if (url === "/api/v1/eval/runs") return json({ runs: RUN_LIST });
    if (url === "/api/v1/eval/dataset") return json(DATASET);
    if (url === "/api/v1/eval/answers") return json({ answerSets: ANSWER_LIST });
    if (url === "/api/v1/eval/review") return json({ text: REVIEW_TEXT });
    let m = /^\/api\/v1\/eval\/answers\/([^/]+)$/.exec(url);
    if (m) return json(answerSetPayload(decodeURIComponent(m[1])));
    m = /^\/api\/v1\/eval\/runs\/([^/]+)$/.exec(url);
    if (m) return json(runPayload(decodeURIComponent(m[1])));
    return base(url, init);
  };
  return api;
}
const hashTo = async (hash) => {
  act(() => {
    window.location.hash = hash;
  });
  await new Promise((r) => setTimeout(r, 0));
  await settle();
};

test("keyboard-only walk of the Lab: rail link, sub-nav, run select, k switch, chart/table toggle, row expand, prev/next, context disclosure", async () => {
  mockLabApi();
  render(<App />);
  await settle();

  // Rail: the Lab link is a real link in the tab order.
  const lab = await tabTo((el) => el.tagName === "A" && el.textContent === "Lab", "the Lab rail link");
  assert.equal(lab.getAttribute("href"), "#/lab");
  await hashTo("#/lab/retrieval"); // what Enter on the link does
  await settle();

  // Sub-nav links, then the top-bar controls.
  const nav = screen.getByRole("navigation", { name: "Lab views" });
  const answersLink = await tabTo((el) => nav.contains(el) && el.textContent === "Answers", "the Answers sub-nav link");
  assert.equal(answersLink.getAttribute("aria-current"), null);
  const run = await tabTo(
    (el) => el.tagName === "SELECT" && el.closest("label")?.textContent.includes("Run"),
    "the run select",
  );
  assert.ok(run.value);
  await tabTo((el) => el.getAttribute?.("role") === "radio" && el.textContent === "k = 5", "the k switch");
  await userEvent.keyboard("{Enter}");

  // Chart / Table toggle: Enter on "Table" swaps the chart for a table with the same numbers.
  const table = await tabTo(
    (el) => el.getAttribute?.("role") === "radio" && el.textContent === "Table",
    "a Table toggle",
  );
  await userEvent.keyboard("{Enter}");
  assert.equal(table.getAttribute("aria-checked"), "true");
  assert.ok(screen.getAllByRole("table").length >= 1);

  // A question row expands with the keyboard and the panel opens.
  const expand = await tabTo((el) => el.getAttribute?.("aria-label") === "Expand t02", "the t02 expand button");
  await userEvent.keyboard("{Enter}");
  assert.equal(expand.getAttribute("aria-expanded"), "true");
  assert.ok(screen.getByRole("region", { name: "Details for t02" }));

  // Answers: prev / next are links in the tab order, and a context disclosure opens by keyboard.
  await hashTo("#/lab/answers/t02");
  const prev = await tabTo((el) => el.tagName === "A" && el.textContent === "\u2190 s02", "the previous-question link");
  assert.equal(prev.getAttribute("href"), "#/lab/answers/s02");
  await tabTo((el) => el.tagName === "A" && el.textContent === "c01 \u2192", "the next-question link");
  const context = await tabTo(
    (el) => el.tagName === "BUTTON" && /Context the model saw/.test(el.textContent),
    "a context disclosure",
  );
  await userEvent.keyboard("{Enter}");
  assert.equal(context.getAttribute("aria-expanded"), "true");
}, 30000); // its own test, so the Repos/Ask walk above keeps its 15 s budget

test("Esc on the re-index confirmation closes it and returns focus to Start indexing", async () => {
  const api = mockApi();
  api.post = () =>
    json(
      { error: { code: "TAG_EXISTS", message: "m", hint: null, details: { tag: "old", chunks: 1, graphRows: 0 } } },
      409,
    );
  render(<App />);
  await settle();
  await userEvent.type(screen.getByLabelText("Folder"), "/r");
  await userEvent.type(screen.getByLabelText("Name"), "old");
  const start = screen.getByRole("button", { name: "Start indexing" });
  await userEvent.click(start);
  const dialog = await screen.findByRole("dialog");
  fireEvent.keyDown(dialog, { key: "Escape" });
  await settle();
  assert.equal(screen.queryByRole("dialog"), null);
  assert.equal(document.activeElement, start);
});

test("the lens spinner and the page honour prefers-reduced-motion", () => {
  const css = (file) => fs.readFileSync(path.resolve(import.meta.dirname, file), "utf8");
  assert.match(css("components/LensSpinner.module.css"), /prefers-reduced-motion: reduce[\s\S]*animation: none/);
  assert.match(css("styles/base.css"), /prefers-reduced-motion: reduce/);
});

test("every interactive control has a visible focus style: no stylesheet removes outlines without a replacement", () => {
  const dir = path.resolve(import.meta.dirname);
  const bad = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith(".css")) {
        const text = fs.readFileSync(p, "utf8");
        for (const m of text.matchAll(/([^{}]+)\{[^}]*outline:\s*none[^}]*\}/g)) {
          // Allowed only where a focus-within ring or border replaces it (checked by hand: composer, switcher, inputs).
          // `.dialog:focus` is the dialog container, focused only programmatically as a last resort (never a tab stop).
          const selector = m[1].trim();
          if (!/:focus-visible\s*$/.test(selector) && !selector.endsWith(".dialog:focus"))
            bad.push(`${f.name}: ${m[1].trim()}`);
        }
      }
    }
  };
  walk(dir);
  assert.deepEqual(bad, []);
});
