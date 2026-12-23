import { test } from "node:test";
import assert from "node:assert/strict";
import { withRetry } from "./withRetry.js";

const quiet = { onRetry: () => {}, sleep: async () => {} };

test("withRetry returns the value when the first try succeeds", async () => {
  let calls = 0;
  assert.equal(await withRetry(async () => (++calls, "ok"), quiet), "ok");
  assert.equal(calls, 1);
});

test("withRetry retries, then succeeds", async () => {
  let calls = 0;
  const slept = [];
  const out = await withRetry(
    async () => {
      if (++calls < 3) throw new Error("boom");
      return "ok";
    },
    { onRetry: () => {}, sleep: async (ms) => slept.push(ms), delayMs: 7 },
  );
  assert.equal(out, "ok");
  assert.equal(calls, 3);
  assert.deepEqual(slept, [7, 7]);
});

test("withRetry gives up after `attempts` and throws the last error", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        throw new Error(`fail ${++calls}`);
      },
      { ...quiet, attempts: 3 },
    ),
    /fail 3/,
  );
  assert.equal(calls, 3);
});

test("withRetry stops at once when shouldRetry is false", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        ++calls;
        throw new Error("permanent");
      },
      { ...quiet, shouldRetry: () => false },
    ),
    /permanent/,
  );
  assert.equal(calls, 1);
});

test("withRetry reports each retry through onRetry", async () => {
  const seen = [];
  let calls = 0;
  await withRetry(
    async () => {
      if (++calls < 2) throw new Error("x");
    },
    { sleep: async () => {}, onRetry: (i) => seen.push(i.attempt) },
  );
  assert.deepEqual(seen, [1]);
});
