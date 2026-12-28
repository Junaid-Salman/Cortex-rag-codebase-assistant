import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import AppProviders from "../AppProviders.jsx";
import Shell from "../Shell.jsx";
import { clearEvalCache } from "../lib/evalCache.js";
import { READY, stubApi } from "../test/fakeApi.js";
import {
  ANSWER_LIST,
  REVIEW_TEXT,
  DATASET as FAKE_DATASET,
  RUN_LIST,
  answerSetPayload,
  runPayload,
} from "../test/fakeEval.js";
import LabScreen from "./LabScreen.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const RUNS = RUN_LIST;
const DATASET = {
  ...FAKE_DATASET,
  questions: [
    ...FAKE_DATASET.questions,
    ...Array.from({ length: 16 }, (_, i) => ({
      id: `q${i}`,
      type: "semantic",
      question: "?",
      expectedFiles: [],
      evidence: "",
    })),
  ],
}; // 20 questions

/** Stub the shell calls plus the two eval routes; `api.evalCalls` counts requests per route. */
function setup({ runs = RUNS, runsResponse } = {}) {
  const api = stubApi({ repos: [READY("a")] });
  api.evalCalls = { runs: 0, dataset: 0, run: 0 };
  api.extra = (url) => {
    if (url === "/api/v1/eval/runs") {
      api.evalCalls.runs++;
      return runsResponse ? runsResponse() : json({ runs });
    }
    const m = /^\/api\/v1\/eval\/runs\/([^/]+)$/.exec(url);
    if (m) {
      api.evalCalls.run++;
      return json(runPayload(decodeURIComponent(m[1])));
    }
    if (url === "/api/v1/eval/review") return json({ text: REVIEW_TEXT });
    if (url === "/api/v1/eval/answers") return json({ answerSets: ANSWER_LIST });
    const set = /^\/api\/v1\/eval\/answers\/([^/]+)$/.exec(url);
    if (set) return json(answerSetPayload(decodeURIComponent(set[1])));
    if (url === "/api/v1/eval/dataset") {
      api.evalCalls.dataset++;
      return json(DATASET);
    }
    throw new Error(url);
  };
  return api;
}

beforeEach(() => {
  localStorage.clear();
  clearEvalCache();
  window.location.hash = "#/lab";
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => act(async () => {});
async function mount() {
  render(
    <AppProviders>
      <Shell />
    </AppProviders>,
  );
  await flush();
  await flush(); // list first, then one request per answer set
}
const goto = (hash) =>
  act(async () => {
    window.location.hash = hash;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

test("the caveat banner is built from the data: repo and question count", async () => {
  setup();
  await mount();
  assert.ok(
    screen.getByText("Measured on one repo (social-network), 20 hand-checked questions, one run each — read differences as signals, not proof."),
  ); // prettier-ignore
});

test("the newest reviewed run is selected by default and k defaults to 5", async () => {
  setup();
  await mount();
  assert.equal(screen.getByRole("combobox", { name: "Run" }).value, RUNS[0].id);
  assert.equal(screen.getByRole("radio", { name: "k = 5" }).getAttribute("aria-checked"), "true");
  assert.equal(screen.getByRole("combobox", { name: "Compare with" }).value, "");
});

test("choices are remembered in localStorage; a stale run id falls back with a note, an unknown k and compare are ignored", async () => {
  setup();
  localStorage.setItem("cortex.lab.run", "eval-gone");
  localStorage.setItem("cortex.lab.compare", "eval-also-gone");
  localStorage.setItem("cortex.lab.k", "7");
  await mount();
  assert.ok(screen.getByText("That run is no longer there"));
  assert.equal(screen.getByRole("combobox", { name: "Run" }).value, RUNS[0].id);
  assert.equal(screen.getByRole("combobox", { name: "Compare with" }).value, "");
  assert.equal(screen.getByRole("radio", { name: "k = 5" }).getAttribute("aria-checked"), "true");

  fireEvent.change(screen.getByRole("combobox", { name: "Run" }), { target: { value: RUNS[1].id } });
  fireEvent.click(screen.getByRole("radio", { name: "k = 10" }));
  assert.equal(localStorage.getItem("cortex.lab.run"), RUNS[1].id);
  assert.equal(localStorage.getItem("cortex.lab.k"), "10");
  assert.equal(screen.queryByText("That run is no longer there"), null);
});

test("API down: error card with Try again, which refetches", async () => {
  const api = setup({ runsResponse: () => json({ error: { code: "INTERNAL", message: "boom", hint: null } }, 500) });
  await mount();
  assert.ok(screen.getByRole("alert"));
  assert.ok(screen.getByText("Something broke inside Cortex"));
  api.evalCalls.runs = 0;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  assert.equal(api.evalCalls.runs, 1);
});

test("no runs: an empty card on the Retrieval view only", async () => {
  setup({ runs: [] });
  await mount();
  assert.ok(screen.getByRole("heading", { name: "No eval runs yet" }));
  assert.ok(screen.getByText("$ npm run eval"));
  await goto("#/lab/review");
  assert.equal(screen.queryByRole("heading", { name: "No eval runs yet" }), null);
  assert.ok(await screen.findByRole("heading", { name: "Answer review" }));
});

test("deep URL #/lab/answers/c01 opens the Answers view on that question", async () => {
  setup();
  window.location.hash = "#/lab/answers/c01";
  await mount();
  assert.ok(screen.getByText("c01 · cross-file"));
  assert.equal(screen.getByRole("link", { name: "Answers" }).getAttribute("aria-current"), "page");
  assert.equal(screen.getByRole("link", { name: "Answers" }).getAttribute("href"), "#/lab/answers/c01");
});

test("the sub-nav is on all three views, follows the hash and sets it on click", async () => {
  setup();
  await mount();
  for (const [hash, name] of [
    ["#/lab/retrieval", "Retrieval"],
    ["#/lab/answers/c01", "Answers"],
    ["#/lab/review", "Review notes"],
  ]) {
    await goto(hash);
    const nav = screen.getByRole("navigation", { name: "Lab views" });
    assert.equal(nav.querySelectorAll("a").length, 3);
    assert.equal(screen.getByRole("link", { name }).getAttribute("aria-current"), "page");
  }
  await act(async () => {
    fireEvent.click(screen.getByRole("link", { name: "Retrieval" }));
    await new Promise((resolve) => setTimeout(resolve, 0)); // jsdom applies the fragment navigation on a later task
  });
  assert.equal(window.location.hash, "#/lab/retrieval");
});

test("the controls (run, compare, k) are on the Retrieval view only", async () => {
  setup();
  await mount();
  assert.ok(screen.getByRole("combobox", { name: "Run" }));
  await goto("#/lab/review");
  assert.equal(screen.queryByRole("combobox", { name: "Run" }), null);
});

test("the Lab has no health pill, and keeps the shared TopBar out", async () => {
  setup();
  await mount();
  assert.equal(screen.queryByRole("heading", { name: "Repositories" }), null);
  assert.equal(document.querySelectorAll("header").length, 1, "only the Lab's own top bar");
});

test("Reload data refetches every mounted eval resource (runs, dataset, the selected run) exactly once", async () => {
  const api = setup();
  await mount();
  assert.deepEqual(api.evalCalls, { runs: 1, dataset: 1, run: 1 });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reload data" })));
  assert.deepEqual(api.evalCalls, { runs: 2, dataset: 2, run: 2 });
});

test("LabScreen renders its own <main> with the class it is given", async () => {
  setup();
  render(
    <AppProviders>
      <LabScreen mainClassName="scroller" />
    </AppProviders>,
  );
  await flush();
  assert.ok(document.querySelector("main.scroller[data-route='lab']"));
});

test("Supabase paused and Ollama down: the Lab still renders its data (it reads local files only)", async () => {
  const api = setup();
  api.health = { ok: false, ollama: { up: false, models: {} }, supabase: { up: false } };
  await mount();
  assert.ok(screen.getByText(/Measured on one repo/));
  assert.ok(screen.getByRole("combobox", { name: "Run" }));
  assert.equal(screen.queryByRole("alert"), null);
});

test("a single polite status announces the whole view: loading, then loaded", async () => {
  setup();
  render(
    <AppProviders>
      <Shell />
    </AppProviders>,
  );
  const live = () => document.querySelectorAll('[aria-live="polite"]');
  assert.equal(live().length, 1, "one live region on the Lab, not one per panel");
  assert.equal(live()[0].textContent, "Loading Retrieval\u2026");
  await flush();
  assert.equal(live().length, 1);
  assert.equal(live()[0].textContent, "Retrieval loaded");
});
