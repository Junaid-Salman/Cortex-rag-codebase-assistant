import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import AppProviders from "../AppProviders.jsx";
import { clearEvalCache } from "../lib/evalCache.js";
import { READY, stubApi } from "../test/fakeApi.js";
import { ANSWER_LIST, DATASET, REVIEW_TEXT, RUN_LIST, answerSetPayload, runPayload } from "../test/fakeEval.js";
import LabScreen from "./LabScreen.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Shell calls plus every eval route. `sets` overrides a set's response; `api.counts` counts requests by route. */
function setup({ sets = {}, list = ANSWER_LIST, dataset = DATASET, runs = RUN_LIST, review } = {}) {
  const api = stubApi({ repos: [READY("social-network")] });
  api.counts = {};
  const hit = (k) => (api.counts[k] = (api.counts[k] ?? 0) + 1);
  api.extra = (url) => {
    if (url === "/api/v1/eval/runs") return (hit("runs"), json({ runs }));
    if (url === "/api/v1/eval/review") return (hit("review"), review?.() ?? json({ text: REVIEW_TEXT }));
    if (url === "/api/v1/eval/dataset") return (hit("dataset"), json(dataset));
    if (url === "/api/v1/eval/answers") return (hit("answers"), json({ answerSets: list }));
    let m = /^\/api\/v1\/eval\/answers\/([^/]+)$/.exec(url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      hit(`set:${id}`);
      return sets[id]?.() ?? json(answerSetPayload(id));
    }
    m = /^\/api\/v1\/eval\/runs\/([^/]+)$/.exec(url);
    if (m) return (hit("run"), json(runPayload(decodeURIComponent(m[1]))));
    throw new Error(url);
  };
  return api;
}

beforeEach(() => {
  localStorage.clear();
  clearEvalCache();
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => act(async () => {});
const goto = (hash) =>
  act(async () => {
    window.location.hash = hash;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function mount(hash = "#/lab/answers/c01") {
  window.location.hash = hash;
  render(
    <AppProviders>
      <LabScreen mainClassName="main" />
    </AppProviders>,
  );
  await flush();
  await flush(); // list first, then one request per answer set
}
const columns = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));

test("c01 is answered by three sets, side by side, in the answer-set order of the API", async () => {
  setup();
  await mount();
  assert.deepEqual(
    columns(),
    ["Legacy prompt", "Cited prompt", "Cited · after chunker fix"],
    "fixed order, not the API order",
  );
  assert.ok(screen.getByRole("heading", { name: "Trace post creation." }));
  assert.ok(screen.getByText("c01 · cross-file"));
  assert.ok(screen.getByText("Expected files:"));
  const header = screen.getByText("Expected files:").parentElement;
  assert.ok(within(header).getByText("posts.js"));
  assert.ok(within(header).getByText("auth.js"));
});

test("expected-file chips show the full repo path", async () => {
  setup();
  await mount("#/lab/answers/t02");
  const header = screen.getByText("Expected files:").parentElement;
  assert.ok(within(header).getByText("routes/a.js"));
  assert.ok(within(header).getByText("routes/files.js"));
});

test("an unknown answer set is placed after the three known ones", async () => {
  const extra = { id: "answers-future", repo: "social-network", promptVersion: "cited", model: "m", count: 1 };
  const api = setup({ list: [extra, ...ANSWER_LIST] });
  const base = api.extra;
  api.extra = (url) =>
    url === "/api/v1/eval/answers/answers-future"
      ? json({ ...answerSetPayload("answers-cited"), meta: extra })
      : base(url);
  await mount();
  assert.deepEqual(columns(), ["Legacy prompt", "Cited prompt", "Cited · after chunker fix", "cited prompt"]);
});

test("an id answered by two sets has two columns; the caveat line names the model", async () => {
  setup();
  await mount("#/lab/answers/s02");
  assert.equal(columns().length, 2);
  assert.ok(
    screen.getByText(
      /One sample per answer; most answers were generated before the comment-chunk fix \(model llama3\.1:8b\)/,
    ),
  );
});

test("no hash id: the first answered question (dataset order) is shown, with no fallback note", async () => {
  setup();
  await mount("#/lab/answers");
  assert.ok(screen.getByText("s02 · semantic"));
  assert.equal(screen.queryByText(/No saved answer for/), null);
});

test("prev/next buttons carry the neighbours' ids, set the hash, and the question follows the hash", async () => {
  setup();
  await mount("#/lab/answers/t02");
  const nav = screen.getByRole("navigation", { name: "Question navigation" });
  assert.equal(within(nav).getByRole("link", { name: "\u2190 s02" }).getAttribute("href"), "#/lab/answers/s02");
  assert.equal(within(nav).getByRole("link", { name: "c01 \u2192" }).getAttribute("href"), "#/lab/answers/c01");
  await goto("#/lab/answers/c01"); // what following the link does
  assert.ok(screen.getByText("c01 · cross-file"));
  assert.equal(columns().length, 3);
});

test("at the ends there is no link on that side (disabled), only the other neighbour", async () => {
  setup();
  await mount("#/lab/answers/s02");
  assert.equal(screen.queryByRole("link", { name: /^\u2190/ }), null);
  assert.equal(screen.getByLabelText("No previous question").getAttribute("aria-disabled"), "true");
  await goto("#/lab/answers/c01");
  assert.equal(screen.queryByRole("link", { name: /\u2192$/ }), null);
  assert.ok(screen.getByRole("link", { name: "\u2190 t02" }));
});

test("an unknown id falls back to the first answered question with a note, and the URL is replaced", async () => {
  setup();
  const before = window.history.length;
  await mount("#/lab/answers/zz9");
  assert.ok(screen.getByText("No saved answer for zz9; showing s02"));
  assert.ok(screen.getByText("s02 · semantic"));
  assert.equal(window.location.hash, "#/lab/answers/s02");
  assert.ok(window.history.length <= before + 1, "replaceState, not a new entry for the fallback");
});

test("an id in the dataset that no set answered (s01) falls back the same way", async () => {
  setup();
  await mount("#/lab/answers/s01");
  assert.ok(screen.getByText("No saved answer for s01; showing s02"));
});

test("one set failing shows its own error card with Try again while the others render", async () => {
  let fail = true;
  const api = setup({
    sets: {
      "answers-cited": () =>
        fail
          ? json({ error: { code: "INTERNAL", message: "boom", hint: null } }, 500)
          : json(answerSetPayload("answers-cited")),
    },
  });
  await mount();
  assert.ok(screen.getByText("Something broke inside Cortex"));
  assert.ok(screen.getByRole("article", { name: "Legacy prompt" }));
  fail = false;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  assert.equal(api.counts["set:answers-cited"], 2);
  assert.ok(screen.getByRole("article", { name: "Cited prompt" }));
});

test("no answer sets: the empty state with the generate command", async () => {
  setup({ list: [] });
  await mount();
  assert.ok(screen.getByRole("heading", { name: "No saved answers yet" }));
  assert.ok(screen.getByText("$ node src/eval/generateAnswers.js --prompt cited"));
});

test("a draft dataset adds the warning line", async () => {
  setup({ dataset: { ...DATASET, status: "draft" } });
  await mount();
  assert.ok(screen.getByText("The question set is still a draft"));
});

test("the Answers view works when the runs list fails (it does not depend on it)", async () => {
  const api = setup();
  const base = api.extra;
  api.extra = (url) =>
    url === "/api/v1/eval/runs" ? json({ error: { code: "INTERNAL", message: "x", hint: null } }, 500) : base(url);
  await mount();
  assert.equal(columns().length, 3);
});

test("nothing is fetched for answers while another view is open; opening Answers fetches each set once", async () => {
  const api = setup();
  await mount("#/lab/retrieval");
  assert.equal(api.counts.answers, undefined);
  await goto("#/lab/answers/c01");
  assert.equal(api.counts.answers, 1);
  for (const s of ANSWER_LIST) assert.equal(api.counts[`set:${s.id}`], 1);
});

test("Reload data refetches the answer list and every set exactly once", async () => {
  const api = setup();
  await mount();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reload data" })));
  assert.equal(api.counts.answers, 2);
  for (const s of ANSWER_LIST) assert.equal(api.counts[`set:${s.id}`], 2, s.id);
  assert.equal(api.counts.dataset, 2);
  assert.equal(api.counts.review, 2);
});

test("the review strip for an id with a row: bold codes and inline code from both cells, and a link to the full review", async () => {
  setup();
  await mount("#/lab/answers/s02");
  const strip = screen.getByRole("complementary", { name: "Review notes for s02" });
  assert.ok(within(strip).getByText("Review notes for s02"));
  assert.equal(within(strip).getByText("WL").tagName, "STRONG");
  assert.equal(within(strip).getByText("jwt.verify").tagName, "CODE");
  assert.ok(within(strip).getByText(/none/));
  assert.equal(within(strip).getByRole("link", { name: "Open the full review" }).getAttribute("href"), "#/lab/review");
});

test("no strip for an id without a row in the review", async () => {
  setup();
  await mount("#/lab/answers/t02");
  assert.ok(screen.getByText("t02 · structural"));
  assert.equal(screen.queryByRole("complementary"), null);
});

test("no strip and no noise when review.md is missing (404); the answers still render", async () => {
  setup({ review: () => json({ error: { code: "NOT_FOUND", message: "No such item.", hint: null } }, 404) });
  await mount("#/lab/answers/s02");
  assert.equal(screen.queryByRole("complementary"), null);
  assert.equal(screen.queryByText("No review notes yet"), null);
  assert.equal(columns().length, 2);
});

test("a 500 on the review shows a one-line muted error with Try again; the answers still render", async () => {
  let fail = true;
  const api = setup({
    review: () =>
      fail ? json({ error: { code: "INTERNAL", message: "boom", hint: null } }, 500) : json({ text: REVIEW_TEXT }),
  });
  await mount("#/lab/answers/s02");
  assert.ok(screen.getByText(/Something broke inside Cortex/));
  assert.equal(columns().length, 2);
  fail = false;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  assert.equal(api.counts.review, 2);
  assert.ok(screen.getByRole("complementary", { name: "Review notes for s02" }));
});
