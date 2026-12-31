import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { clearEvalCache, reloadEval } from "../lib/evalCache.js";
import { stubApi } from "../test/fakeApi.js";
import { ANSWER_LIST, DATASET, answerSetPayload } from "../test/fakeEval.js";
import { useAnswersData } from "./useAnswersData.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const flush = () => act(async () => {});

/** A request the test releases by hand, so the order the sets settle in is the test's choice. */
function deferred() {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
}

/**
 * Routes for the list, the dataset and each set. `hold` names the routes ("dataset", or a set id) that wait for a
 * deferred; `fail` names sets that return a 500. `gates` collects the deferreds so a test can release them in order.
 */
function setup({ list = ANSWER_LIST, hold = [], fail = [] } = {}) {
  const api = stubApi();
  const gates = {};
  api.counts = {};
  const gate = (name, make) => {
    api.counts[name] = (api.counts[name] ?? 0) + 1;
    if (!hold.includes(name)) return make();
    gates[name] = deferred();
    return gates[name].promise.then(make);
  };
  api.extra = (url) => {
    if (url === "/api/v1/eval/answers") return json({ answerSets: list });
    if (url === "/api/v1/eval/dataset") return gate("dataset", () => json(DATASET));
    const m = /^\/api\/v1\/eval\/answers\/([^/]+)$/.exec(url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      return gate(id, () =>
        fail.includes(id)
          ? json({ error: { code: "INTERNAL", message: "boom", hint: null } }, 500)
          : json(answerSetPayload(id)),
      );
    }
    throw new Error(url);
  };
  return { api, gates };
}

function Probe({ enabled = true }) {
  const d = useAnswersData(enabled);
  return <p data-testid="out">{JSON.stringify({ settled: d.settled, failed: d.failed, answered: d.answered })}</p>;
}
const out = () => JSON.parse(screen.getByTestId("out").textContent);
const release = (gates, ...names) => act(async () => names.forEach((n) => gates[n].release()));

beforeEach(() => clearEvalCache());
afterEach(() => vi.unstubAllGlobals());

const ALL = ["s02", "t02", "c01"];

test("the small set first: not settled and only its ids answered, until the last set lands", async () => {
  const { gates } = setup({ hold: ["answers-cited", "answers-legacy"] });
  render(<Probe />);
  await flush();
  assert.deepEqual(out(), { settled: false, failed: false, answered: ["c01"] });
  await release(gates, "answers-legacy");
  assert.equal(out().settled, false);
  await release(gates, "answers-cited");
  assert.deepEqual(out(), { settled: true, failed: false, answered: ALL });
});

test("every set held, released in reverse order: settled only after the last, answered in dataset order", async () => {
  const { gates } = setup({ hold: ["answers-cited", "answers-cited-postfix", "answers-legacy"] });
  render(<Probe />);
  await flush();
  assert.equal(out().settled, false);
  assert.deepEqual(out().answered, []);
  await release(gates, "answers-legacy");
  assert.equal(out().settled, false);
  await release(gates, "answers-cited-postfix");
  assert.equal(out().settled, false);
  await release(gates, "answers-cited");
  assert.deepEqual(out(), { settled: true, failed: false, answered: ALL });
});

test("the dataset landing last: not settled until it does", async () => {
  const { gates } = setup({ hold: ["dataset"] });
  render(<Probe />);
  await flush();
  assert.equal(out().settled, false, "every set is in but the dataset is not");
  await release(gates, "dataset");
  assert.deepEqual(out(), { settled: true, failed: false, answered: ALL });
});

test("a set that fails: settled and failed, and its ids are not answered", async () => {
  setup({ fail: ["answers-cited"] });
  render(<Probe />);
  await flush();
  assert.deepEqual(out(), { settled: true, failed: true, answered: ["s02", "c01"] });
});

test("no answer sets: settled at once, nothing failed", async () => {
  setup({ list: [] });
  render(<Probe />);
  await flush();
  assert.deepEqual(out(), { settled: true, failed: false, answered: [] });
});

test("everything cached: settled on the first render of a second mount", async () => {
  setup();
  const first = render(<Probe />);
  await flush();
  assert.equal(out().settled, true);
  first.unmount();
  const seen = [];
  function Spy() {
    const d = useAnswersData(true);
    seen.push(d.settled);
    return null;
  }
  render(<Spy />);
  assert.equal(seen[0], true, "no skeleton flash");
});

test("disabled: nothing is fetched and it never settles", async () => {
  const { api } = setup();
  render(<Probe enabled={false} />);
  await flush();
  assert.equal(out().settled, false);
  assert.deepEqual(api.counts, {});
});

test("Reload data: settled drops while the sets refetch and is back after the last one", async () => {
  const { api, gates } = setup();
  render(<Probe />);
  await flush();
  assert.equal(out().settled, true);
  // Hold the refetch of one set only: the reload's second generation of requests.
  const base = api.extra;
  const hold = deferred();
  api.extra = (url) => (url === "/api/v1/eval/answers/answers-cited" ? hold.promise.then(() => base(url)) : base(url));
  await act(async () => reloadEval());
  await flush();
  assert.equal(out().settled, false);
  await act(async () => hold.release());
  assert.deepEqual(out(), { settled: true, failed: false, answered: ALL });
  assert.deepEqual(Object.keys(gates), []);
});
