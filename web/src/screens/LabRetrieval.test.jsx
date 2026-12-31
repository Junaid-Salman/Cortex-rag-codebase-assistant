import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import AppProviders from "../AppProviders.jsx";
import { clearEvalCache } from "../lib/evalCache.js";
import { READY, stubApi } from "../test/fakeApi.js";
import { DATASET, RUN_LIST, runPayload } from "../test/fakeEval.js";
import LabRetrieval from "./LabRetrieval.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const [NEW, OLD] = RUN_LIST;

/** Shell calls plus `GET /eval/runs/:id` and `/eval/dataset`; returns `calls` (requested run ids) and the api. */
function stub(handlers = {}, repos = [READY("social-network")], dataset = DATASET) {
  const calls = [];
  const api = stubApi({ repos });
  api.datasetCalls = 0;
  api.extra = (url) => {
    if (url === "/api/v1/eval/dataset") {
      api.datasetCalls++;
      return json(dataset);
    }
    const m = /^\/api\/v1\/eval\/runs\/([^/]+)$/.exec(url);
    if (!m) throw new Error(url);
    const id = decodeURIComponent(m[1]);
    calls.push(id);
    return handlers[id]?.() ?? json(runPayload(id, id === OLD.id ? { tweak: -0.03, t02Hybrid: 0.5 } : {}));
  };
  calls.api = api;
  return calls;
}

beforeEach(() => {
  clearEvalCache();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());
const flush = () => act(async () => {});
const ui = (props) => (
  <AppProviders>
    <LabRetrieval run={NEW} compare={null} k={5} {...props} />
  </AppProviders>
);
async function mount(props) {
  render(ui(props));
  await flush();
}

test("four hybrid stat cards with the real k=5 numbers and deltas against naive", async () => {
  stub();
  await mount();
  const card = (name) => screen.getByRole("article", { name });
  assert.ok(within(card("Recall · hybrid")).getByText("0.99"));
  assert.ok(within(card("Recall · hybrid")).getByText("+0.16 vs naive"));
  assert.ok(within(card("Hit rate · hybrid")).getByText("100%"));
  assert.ok(within(card("Hit rate · hybrid")).getByText("same as naive"));
  assert.ok(within(card("MRR · hybrid")).getByText("\u22120.05 vs naive"));
  assert.ok(within(card("Precision · hybrid")).getByText("+0.04 vs naive"));
});

test("both charts render from the one run fetch, configs in the fixed order despite the data order", async () => {
  const calls = stub();
  await mount();
  assert.deepEqual([...calls], [NEW.id]);
  const legend = within(screen.getByRole("list", { name: "Legend" })).getAllByRole("listitem");
  assert.deepEqual(
    legend.map((i) => i.textContent),
    ["naive", "ast", "graph", "hybrid"],
  );
  assert.equal(screen.getAllByRole("img").length, 2);
  assert.ok(screen.getByText("semantic · 8"));
  assert.ok(screen.getByText("cross-file · 4"));
});

test("switching k re-renders from summary['10'] without a new request", async () => {
  const calls = stub();
  const view = render(ui());
  await flush();
  assert.ok(screen.getByText("All metrics at k = 5"));
  view.rerender(ui({ k: 10 }));
  assert.ok(screen.getByText("All metrics at k = 10"));
  assert.ok(within(screen.getByRole("article", { name: "Recall · hybrid" })).getByText("+0.13 vs naive"));
  assert.equal(calls.length, 1);
});

test("picking a compare run fetches it once and adds the second line and a table delta column", async () => {
  const calls = stub();
  await mount({ compare: OLD });
  assert.deepEqual([...calls].sort(), [NEW.id, OLD.id].sort());
  assert.ok(within(screen.getByRole("article", { name: "Recall · hybrid" })).getByText("vs 15 Oct: +0.03"));
  assert.ok(within(screen.getByRole("article", { name: "MRR · hybrid" })).getByText("vs 15 Oct: +0.00"));
  fireEvent.click(screen.getAllByRole("radio", { name: "Table" })[0]);
  assert.ok(screen.getByRole("columnheader", { name: "Recall vs 15 Oct" }));
});

test("a draft run gets the warning banner; a reviewed one does not", async () => {
  stub();
  await mount({ run: { ...NEW, status: "draft" } });
  assert.ok(screen.getByText("This run used a draft dataset — a smoke test, not a result"));
});

test("a reviewed run shows no draft banner", async () => {
  stub();
  await mount();
  assert.equal(screen.queryByText(/draft dataset/), null);
});

test("a run that fails to load shows an error card, and Try again refetches it", async () => {
  let fail = true;
  const calls = stub({
    [NEW.id]: () =>
      fail
        ? json({ error: { code: "NOT_FOUND", message: "No such item.", hint: null } }, 404)
        : json(runPayload(NEW.id)),
  });
  await mount();
  assert.ok(screen.getByText("That eval data is gone"));
  fail = false;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  assert.equal(calls.length, 2);
  assert.ok(screen.getByRole("article", { name: "Recall · hybrid" }));
});

test("a run without k=10 or without naive/graph: dashes, no NaN, no delta line", async () => {
  stub({ [NEW.id]: () => json(runPayload(NEW.id, { ks: [5], configs: ["ast", "hybrid"] })) });
  await mount();
  assert.equal(screen.queryByText(/vs naive/), null);
  assert.doesNotMatch(document.body.textContent, /NaN/);
  assert.equal(screen.getAllByRole("img").length, 2);
});

test("a k the run does not have renders dashes rather than crashing", async () => {
  stub();
  await mount({ k: 99 });
  assert.doesNotMatch(document.body.textContent, /NaN/);
});

test("the per-question table lists the questions in dataset order and shares the dataset request", async () => {
  const calls = stub();
  await mount();
  const table = screen.getByRole("table", { name: "" }) ?? null;
  assert.ok(table);
  const ids = [...document.querySelectorAll("tbody th button")].map((b) => b.textContent);
  assert.deepEqual(ids, ["s01", "s02", "t02", "c01"]);
  assert.equal(calls.api.datasetCalls, 1);
});

test("with a compare run the table flags rows whose recall changed, and only those", async () => {
  stub();
  await mount({ compare: OLD });
  const flagged = screen.getAllByText("changed vs 15 Oct");
  assert.equal(flagged.length, 1);
  assert.match(flagged[0].closest("tr").textContent, /Who calls protect\?/);
});

test("Open in Ask is offered only when the dataset's repo is registered with a folder and ready", async () => {
  stub({}, [READY("social-network")]);
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Expand t02" }));
  assert.ok(screen.getAllByRole("link", { name: "Open routes/a.js in Ask" }).length > 0);
});

test("Open in Ask is hidden when the repo is not registered, shown nowhere", async () => {
  stub({}, [READY("other")]);
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Expand t02" }));
  assert.equal(screen.queryByText("Open in Ask"), null);
});

test("Open in Ask is disabled with the tooltip while the repo is indexing", async () => {
  stub({}, [READY("social-network", { state: "indexing" })]);
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Expand t02" }));
  assert.equal(screen.getAllByText("Open in Ask")[0].getAttribute("title"), "Ask works once the index is ready");
});

test("a draft question set adds the warning line above the overview", async () => {
  stub({}, [READY("social-network")], { ...DATASET, status: "draft" });
  await mount();
  assert.ok(screen.getByText("The question set is still a draft"));
});

test("a compared run that lacks a config shows dashes for it, never NaN, and no changed badge for it", async () => {
  stub({ [OLD.id]: () => json(runPayload(OLD.id, { configs: ["naive", "hybrid"] })) });
  await mount({ compare: OLD });
  fireEvent.click(screen.getAllByRole("radio", { name: "Table" })[0]);
  const row = screen.getByRole("row", { name: /^graph/ });
  assert.ok(
    within(row)
      .getAllByRole("cell")
      .some((c) => c.textContent === "\u2014"),
  );
  assert.doesNotMatch(document.body.textContent, /NaN/);
});
