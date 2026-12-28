// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { askReducer, initialAskState, isActive } from "./askMachine.js";

const run = (actions, from = initialAskState) => actions.reduce(askReducer, from);
const submit = { type: "submit", tag: "t", question: "why?", now: 1000 };
const retrieval = {
  type: "retrieval",
  data: { askId: "a1", sources: [{ rank: 1, source: "a.js" }], warnings: ["NO_GRAPH_ROWS"] },
};

test("submit starts retrieving with a fresh state and the client start time", () => {
  const s = run([submit]);
  assert.equal(s.status, "retrieving");
  assert.equal(s.tag, "t");
  assert.equal(s.question, "why?");
  assert.equal(s.promptVersion, "cited");
  assert.equal(s.startedAt, 1000);
  assert.deepEqual(s.sources, []);
});

test("happy path: retrieving -> waiting -> streaming -> done", () => {
  let s = run([submit, retrieval]);
  assert.equal(s.status, "waiting");
  assert.equal(s.askId, "a1");
  assert.deepEqual(s.warnings, ["NO_GRAPH_ROWS"]);
  s = run(
    [
      { type: "token", text: "Hel" },
      { type: "token", text: "lo" },
    ],
    s,
  );
  assert.equal(s.status, "streaming");
  assert.equal(s.answer, "Hello");
  s = run(
    [{ type: "done", data: { answer: "Hello", seconds: 12.5, citationCheck: { files: [] }, reason: undefined } }],
    s,
  );
  assert.equal(s.status, "done");
  assert.equal(s.seconds, 12.5);
  assert.deepEqual(s.citationCheck, { files: [] });
  assert.equal(s.reason, null);
  assert.deepEqual(s.sources, [{ rank: 1, source: "a.js" }], "sources survive done");
});

test("done.answer replaces the concatenated tokens (the server's text is authoritative)", () => {
  const s = run([
    submit,
    retrieval,
    { type: "token", text: "draft" },
    { type: "done", data: { answer: "final", seconds: 1, citationCheck: null, reason: "NO_REPO_ROOT" } },
  ]);
  assert.equal(s.answer, "final");
  assert.equal(s.citationCheck, null);
  assert.equal(s.reason, "NO_REPO_ROOT");
});

test("a token before retrieval is ignored", () => {
  const s = run([submit, { type: "token", text: "early" }]);
  assert.equal(s.status, "retrieving");
  assert.equal(s.answer, "");
});

test("retrieval, done and tokens do nothing from idle", () => {
  assert.equal(run([retrieval]), initialAskState);
  assert.equal(run([{ type: "token", text: "x" }]), initialAskState);
  assert.equal(run([{ type: "done", data: { answer: "x" } }]), initialAskState);
});

test("SSE error CANCELLED -> cancelled and keeps sources and partial answer; other codes -> error", () => {
  const partial = run([submit, retrieval, { type: "token", text: "part" }]);
  const cancelled = run([{ type: "sse-error", error: { code: "CANCELLED", message: "m", hint: null } }], partial);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.answer, "part");
  assert.equal(cancelled.sources.length, 1);
  assert.equal(cancelled.error.hint, null);

  const failed = run(
    [{ type: "sse-error", error: { code: "MODEL_MISSING", message: "no", hint: "pull", details: { model: "x" } } }],
    partial,
  );
  assert.equal(failed.status, "error");
  assert.equal(failed.error.code, "MODEL_MISSING");
  assert.deepEqual(failed.error.details, { model: "x" });
});

test("http-error BUSY -> busy and keeps details; other codes -> error", () => {
  const busyErr = {
    status: 409,
    code: "BUSY",
    message: "busy",
    hint: "wait",
    details: { tag: "t", askId: "z", startedAt: "2026-12-25T00:00:00.000Z" },
  };
  const busy = run([submit, { type: "http-error", error: busyErr }]);
  assert.equal(busy.status, "busy");
  assert.deepEqual(busy.error.details, busyErr.details);
  assert.equal(busy.finishing, false);
  assert.equal(run([submit, { type: "http-error", error: busyErr, finishing: true }]).finishing, true);

  const unknown = run([submit, { type: "http-error", error: { status: 404, code: "UNKNOWN_TAG", message: "no" } }]);
  assert.equal(unknown.status, "error");
  assert.equal(unknown.finishing, false);
});

test("cancel-requested only applies to a running answer; tokens still accumulate while cancelling", () => {
  assert.equal(run([{ type: "cancel-requested" }]).status, "idle");
  let s = run([submit, retrieval, { type: "cancel-requested" }]);
  assert.equal(s.status, "cancelling");
  s = run([{ type: "token", text: "late" }], s);
  assert.equal(s.status, "cancelling");
  assert.equal(s.answer, "late");
  // A done that races the Stop still wins.
  assert.equal(run([{ type: "done", data: { answer: "late", seconds: 1 } }], s).status, "done");
});

test("watchdog -> lost only while active", () => {
  assert.equal(run([submit, retrieval, { type: "watchdog" }]).status, "lost");
  const done = run([submit, retrieval, { type: "done", data: { answer: "x" } }]);
  assert.equal(run([{ type: "watchdog" }], done).status, "done");
  assert.equal(run([{ type: "watchdog" }]).status, "idle");
});

test("submit while an answer is in flight is ignored; after a result it starts fresh", () => {
  const active = run([submit, retrieval]);
  assert.equal(askReducer(active, { ...submit, question: "other" }), active);
  const failed = run([{ type: "sse-error", error: { code: "INTERNAL", message: "x" } }], active);
  const again = askReducer(failed, { ...submit, question: "again", now: 5 });
  assert.equal(again.status, "retrieving");
  assert.equal(again.question, "again");
  assert.equal(again.error, null);
  assert.deepEqual(again.sources, []);
});

test("reset returns to idle but never drops a running answer", () => {
  const active = run([submit, retrieval]);
  assert.equal(askReducer(active, { type: "reset" }), active);
  assert.equal(run([{ type: "sse-error", error: { code: "INTERNAL" } }, { type: "reset" }], active), initialAskState);
});

test("isActive covers the in-flight statuses only", () => {
  for (const status of ["retrieving", "waiting", "streaming", "cancelling"]) assert.ok(isActive({ status }));
  for (const status of ["idle", "done", "cancelled", "error", "busy", "lost"]) assert.ok(!isActive({ status }));
});

test("unknown actions leave the state alone", () => {
  assert.equal(askReducer(initialAskState, { type: "nope" }), initialAskState);
});

test("H1: http-error (the connection dying mid-answer) ends waiting and streaming as an error", () => {
  const dead = {
    type: "http-error",
    error: { status: 0, code: "API_UNREACHABLE", message: "Cortex's API isn't reachable." },
  };
  for (const actions of [
    [submit, retrieval],
    [submit, retrieval, { type: "token", text: "part" }],
  ]) {
    const s = run([...actions, dead]);
    assert.equal(s.status, "error");
    assert.equal(s.error.code, "API_UNREACHABLE");
    assert.equal(isActive(s), false, "no longer answering");
    assert.equal(s.answer, actions.length === 3 ? "part" : "", "the partial answer and sources are kept");
    assert.equal(s.sources.length, 1);
  }
  assert.equal(run([submit, retrieval, { type: "cancel-requested" }, dead]).status, "error", "also while cancelling");
});

test("H1: BUSY only means 'refused' before retrieval; after it, it is an ordinary error", () => {
  const busy = {
    type: "http-error",
    error: { status: 409, code: "BUSY", message: "busy", details: { askId: "z" } },
    finishing: true,
  };
  assert.equal(run([submit, busy]).status, "busy");
  assert.equal(run([submit, busy]).finishing, true);
  const late = run([submit, retrieval, busy]);
  assert.equal(late.status, "error");
  assert.equal(late.finishing, false);
});

test("http-error is ignored when nothing is in flight", () => {
  assert.equal(run([{ type: "http-error", error: { code: "API_UNREACHABLE" } }]), initialAskState);
  const done = run([submit, retrieval, { type: "done", data: { answer: "x" } }]);
  assert.equal(run([{ type: "http-error", error: { code: "API_UNREACHABLE" } }], done).status, "done");
});
