// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  MAX_EXCHANGES,
  appendExchange,
  clearHistory,
  loadHistory,
  recallAsk,
  rememberAsk,
  stripSources,
} from "./history.js";

/** In-memory Storage. `failures` makes the next N setItem calls throw QuotaExceededError. */
function fakeStorage({ failures = 0, limit = Infinity } = {}) {
  const map = new Map();
  let remaining = failures;
  const total = () => [...map.values()].reduce((n, v) => n + v.length, 0);
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    removeItem: (k) => void map.delete(k),
    setItem(k, v) {
      const prior = map.get(k)?.length ?? 0;
      if (remaining > 0 || total() - prior + v.length > limit) {
        remaining = Math.max(0, remaining - 1);
        throw new DOMException("full", "QuotaExceededError");
      }
      map.set(k, v);
    },
  };
}

const exchange = (n, extra = {}) => ({
  at: n,
  question: `q${n}`,
  answer: `a${n}`,
  sources: [{ rank: 1, source: "a.js", preview: "p", text: "FULL CHUNK TEXT" }],
  ...extra,
});

test("saved sources keep preview and drop text", () => {
  const storage = fakeStorage();
  appendExchange("t", exchange(1), storage);
  const [saved] = loadHistory("t", storage);
  assert.equal(saved.sources[0].preview, "p");
  assert.equal("text" in saved.sources[0], false);
  assert.ok(!storage.getItem("cortex.history.t").includes("FULL CHUNK TEXT"));
});

test("stripSources does not mutate its input and tolerates junk", () => {
  const input = [{ text: "x", rank: 1 }];
  stripSources(input);
  assert.equal(input[0].text, "x");
  assert.deepEqual(stripSources(undefined), []);
});

test("history is keyed by tag and capped at the last 20", () => {
  const storage = fakeStorage();
  for (let i = 1; i <= MAX_EXCHANGES + 5; i++) appendExchange("t", exchange(i), storage);
  appendExchange("other", exchange(99), storage);
  const list = loadHistory("t", storage);
  assert.equal(list.length, MAX_EXCHANGES);
  assert.equal(list[0].question, "q6");
  assert.equal(list.at(-1).question, `q${MAX_EXCHANGES + 5}`);
  assert.equal(loadHistory("other", storage).length, 1);
});

test("clearHistory removes only that tag", () => {
  const storage = fakeStorage();
  appendExchange("a", exchange(1), storage);
  appendExchange("b", exchange(2), storage);
  clearHistory("a", storage);
  assert.deepEqual(loadHistory("a", storage), []);
  assert.equal(loadHistory("b", storage).length, 1);
});

test("a quota error once evicts the oldest exchange (across tags) and the save succeeds", () => {
  const storage = fakeStorage();
  appendExchange("old", exchange(1), storage); // the globally oldest
  appendExchange("t", exchange(5), storage);
  // Build a storage that fails exactly once, over the same data.
  let failedOnce = false;
  const wrapped = {
    get length() {
      return storage.length;
    },
    key: (i) => storage.key(i),
    getItem: (k) => storage.getItem(k),
    removeItem: (k) => storage.removeItem(k),
    setItem(k, v) {
      if (!failedOnce) {
        failedOnce = true;
        throw new DOMException("full", "QuotaExceededError");
      }
      storage.setItem(k, v);
    },
  };
  const result = appendExchange("t", exchange(9), wrapped);
  assert.equal(result.saved, true);
  assert.deepEqual(loadHistory("old", storage), [], "oldest exchange evicted from the other tag");
  assert.deepEqual(
    loadHistory("t", storage).map((e) => e.question),
    ["q5", "q9"],
  );
});

test("eviction also drops this tag's own older exchanges, never the new one", () => {
  const storage = fakeStorage({ limit: 700 });
  for (let i = 1; i <= 6; i++) appendExchange("t", exchange(i, { answer: "x".repeat(40) }), storage);
  const list = loadHistory("t", storage);
  assert.ok(list.length < 6 && list.length >= 1);
  assert.equal(list.at(-1).question, "q6");
});

test("a storage that always refuses never throws and reports unsaved", () => {
  const storage = fakeStorage({ failures: Infinity });
  const result = appendExchange("t", exchange(1), storage);
  assert.equal(result.saved, false);
  assert.equal(result.list.length, 1, "the in-memory list still has the exchange");
});

test("missing storage and corrupt data are tolerated", () => {
  assert.deepEqual(loadHistory("t", null), []);
  assert.equal(appendExchange("t", exchange(1), null).saved, false);
  const storage = fakeStorage();
  storage.map.set("cortex.history.t", "{not json");
  assert.deepEqual(loadHistory("t", storage), []);
  storage.map.set("cortex.history.t", '{"a":1}');
  assert.deepEqual(loadHistory("t", storage), []);
  clearHistory("t", null);
});

test("rememberAsk/recallAsk return the question only for the matching askId", () => {
  const storage = fakeStorage();
  rememberAsk("a1", "what is protect?", storage);
  assert.equal(recallAsk("a1", storage), "what is protect?");
  assert.equal(recallAsk("other", storage), null);
  assert.equal(recallAsk("a1", null), null);
  rememberAsk("a2", "newer", storage);
  assert.equal(recallAsk("a1", storage), null, "only the latest ask is kept");
});
