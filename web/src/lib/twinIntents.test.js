// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { addIntent, claimIntent, dropIntent, loadIntents } from "./twinIntents.js";

function storage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}
const intent = { astJobId: "j1", name: "my-api", repoPath: "/r" };

test("an intent is claimed exactly once, and the claim is persisted before it returns", () => {
  const s = storage();
  addIntent(intent, s);
  assert.equal(loadIntents(s)[0].twinStarted, false);
  const first = claimIntent("j1", s);
  assert.deepEqual([first.name, first.repoPath], ["my-api", "/r"]);
  assert.equal(loadIntents(s)[0].twinStarted, true);
  assert.equal(claimIntent("j1", s), null, "a second claim (a second end event or page load) gets nothing");
});

test("unknown ids, dropped intents and corrupt storage give nothing", () => {
  const s = storage();
  assert.equal(claimIntent("nope", s), null);
  addIntent(intent, s);
  dropIntent("j1", s);
  assert.equal(claimIntent("j1", s), null);
  s.setItem("cortex.twinIntents", "{oops");
  assert.deepEqual(loadIntents(s), []);
  assert.equal(claimIntent("j1", null), null);
});

test("re-adding the same job id resets its intent instead of duplicating it", () => {
  const s = storage();
  addIntent(intent, s);
  claimIntent("j1", s);
  addIntent(intent, s);
  assert.equal(loadIntents(s).length, 1);
  assert.equal(loadIntents(s)[0].twinStarted, false);
});
