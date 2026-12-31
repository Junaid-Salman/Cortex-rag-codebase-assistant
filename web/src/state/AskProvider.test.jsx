import { useEffect } from "react";
import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import AskProvider from "./AskProvider.jsx";
import { useAsk } from "./useAsk.js";
import { loadHistory } from "../lib/history.js";

const enc = new TextEncoder();

/** Scripted API: one controllable ask stream plus recorded cancel/status calls. */
function setupApi({ status = { busy: false, askId: null, tag: null, startedAt: null }, askResponse } = {}) {
  const calls = { cancel: [], ask: [], status: 0 };
  const api = { status, stream: null, askSignal: null, calls };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      if (url === "/api/v1/ask/status") {
        calls.status++;
        return new Response(JSON.stringify(api.status));
      }
      if (url === "/api/v1/ask/cancel") {
        calls.cancel.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ cancelled: true }));
      }
      if (url === "/api/v1/ask") {
        calls.ask.push(JSON.parse(init.body));
        api.askSignal = init.signal;
        if (askResponse) return askResponse();
        let controller;
        const body = new ReadableStream({
          start(c) {
            controller = c;
          },
        });
        api.stream = {
          send: (event, data) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
          ping: () => controller.enqueue(enc.encode(": ping\n\n")),
          fail: () => controller.error(new TypeError("terminated")),
          close: () => controller.close(),
        };
        return new Response(body, { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  return api;
}

// The latest context value, published from an effect (the hooks lint forbids assigning outside variables in render).
const holder = { current: null };
function Probe() {
  const value = useAsk();
  useEffect(() => {
    holder.current = value;
  });
  return <p data-testid="status">{value.state.status}</p>;
}
const status = () => screen.getByTestId("status").textContent;
const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));
const advance = (ms) => act(async () => vi.advanceTimersByTimeAsync(ms));
const startAsk = async (request = { tag: "t", question: "why?" }) => {
  await act(async () => {
    void holder.current.ask(request);
    await vi.advanceTimersByTimeAsync(0);
  });
};
const send = async (api, event, data) => {
  await act(async () => {
    api.stream.send(event, data);
    await vi.advanceTimersByTimeAsync(0);
  });
};
const RETRIEVAL = {
  askId: "a1",
  tag: "t",
  sources: [{ rank: 1, source: "a.js", preview: "p", text: "BIG TEXT" }],
  warnings: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount() {
  const view = render(
    <AskProvider>
      <Probe />
    </AskProvider>,
  );
  await flush();
  return view;
}

test("a full answer walks the states and is saved to history without source text", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  assert.equal(status(), "retrieving");
  await send(api, "retrieval", RETRIEVAL);
  assert.equal(status(), "waiting");
  await send(api, "token", { text: "Hello" });
  assert.equal(status(), "streaming");
  await send(api, "done", { answer: "Hello", seconds: 3, citationCheck: null, reason: "NO_REPO_ROOT" });
  assert.equal(status(), "done");
  assert.equal(holder.current.state.answer, "Hello");
  const saved = loadHistory("t");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].question, "why?");
  assert.equal(saved[0].sources[0].preview, "p");
  assert.equal("text" in saved[0].sources[0], false);
  assert.equal(holder.current.historyFor("t").length, 1);
  assert.deepEqual(api.calls.ask, [{ tag: "t", question: "why?", promptVersion: "cited" }]);
});

test("unmounting a screen below the provider does not cancel the stream", async () => {
  const api = setupApi();
  function Screen() {
    return <span>screen</span>;
  }
  let view;
  await act(async () => {
    view = render(
      <AskProvider>
        <Probe />
        <Screen />
      </AskProvider>,
    );
  });
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  // "Navigate away": a child disappears while the provider stays.
  view.rerender(
    <AskProvider>
      <Probe />
    </AskProvider>,
  );
  await send(api, "token", { text: "still" });
  assert.equal(status(), "streaming");
  assert.equal(holder.current.state.answer, "still");
  assert.equal(api.askSignal.aborted, false);
  assert.equal(api.calls.cancel.length, 0);
});

test("a second ask while one is in flight is ignored", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await startAsk({ tag: "t", question: "another" });
  assert.equal(api.calls.ask.length, 1);
});

test("Stop after retrieval posts the askId, then aborts the fetch after 5 s without CANCELLED", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  await act(async () => {
    void holder.current.stop();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(status(), "cancelling");
  assert.deepEqual(api.calls.cancel, [{ askId: "a1" }]);
  assert.equal(api.askSignal.aborted, false);
  await advance(4900);
  assert.equal(api.askSignal.aborted, false);
  await advance(200);
  assert.equal(api.askSignal.aborted, true);
  assert.equal(status(), "cancelled");
  assert.equal(holder.current.state.sources.length, 1, "sources kept");
});

test("Stop after retrieval: a CANCELLED event ends the stream without aborting", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  await act(async () => {
    void holder.current.stop();
    await vi.advanceTimersByTimeAsync(0);
  });
  await send(api, "error", { code: "CANCELLED", message: "The answer was cancelled.", hint: null });
  assert.equal(status(), "cancelled");
  await act(async () => {
    api.stream.close(); // the server ends the stream after the error event
    await vi.advanceTimersByTimeAsync(0);
  });
  await advance(10000);
  assert.equal(api.askSignal.aborted, false, "grace timer cleared once the stream ended");
});

test("Stop before retrieval never calls cancelAsk: it only aborts the fetch", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await act(async () => {
    void holder.current.stop();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.calls.cancel, [], "no bare POST /ask/cancel");
  assert.equal(api.askSignal.aborted, true);
  assert.equal(status(), "cancelled");
});

test("beforeunload is armed only while an answer is in flight and asks for the generic prompt", async () => {
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  const api = setupApi();
  await mount();
  const handlers = () => add.mock.calls.filter(([type]) => type === "beforeunload");
  assert.equal(handlers().length, 0);
  await startAsk();
  assert.equal(handlers().length, 1);
  const handler = handlers()[0][1];
  const event = { preventDefault: vi.fn(), returnValue: undefined };
  handler(event);
  assert.equal(event.preventDefault.mock.calls.length, 1);
  assert.equal(event.returnValue, "");
  await send(api, "retrieval", RETRIEVAL);
  await send(api, "done", { answer: "x", seconds: 1, citationCheck: null });
  assert.ok(remove.mock.calls.some(([type, fn]) => type === "beforeunload" && fn === handler));
  add.mockRestore();
  remove.mockRestore();
});

test("60 s with no bytes at all -> lost, fetch aborted; pings keep it alive", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  for (let i = 0; i < 6; i++) {
    await advance(30000);
    await act(async () => {
      api.stream.ping();
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  assert.equal(status(), "waiting", "three minutes of pings do not trip the watchdog");
  await advance(60001);
  assert.equal(status(), "lost");
  assert.equal(api.askSignal.aborted, true);
});

test("409 BUSY before any stream -> busy with details", async () => {
  const envelope = {
    error: {
      code: "BUSY",
      message: "busy",
      hint: "wait",
      details: { tag: "t", askId: "z", startedAt: "2026-12-25T00:00:00.000Z" },
    },
  };
  setupApi({ askResponse: async () => new Response(JSON.stringify(envelope), { status: 409 }) });
  await mount();
  await startAsk();
  assert.equal(status(), "busy");
  assert.equal(holder.current.state.error.details.askId, "z");
  assert.equal(holder.current.state.finishing, false);
  assert.equal(holder.current.otherAsk.askId, "z");
});

test("a BUSY within 30 s of our own Stop before retrieval is 'finishing', later it is not", async () => {
  const envelope = {
    error: { code: "BUSY", message: "busy", hint: null, details: { tag: "t", askId: "unknown", startedAt: "x" } },
  };
  let first = true;
  const api = setupApi();
  const originalFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url, init) => {
    if (url === "/api/v1/ask") {
      if (!first) return new Response(JSON.stringify(envelope), { status: 409 });
      first = false;
    }
    return originalFetch(url, init);
  });
  await mount();
  await startAsk();
  await act(async () => {
    void holder.current.stop();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(status(), "cancelled");
  await advance(5000);
  await startAsk();
  assert.equal(status(), "busy");
  assert.equal(holder.current.state.finishing, true);

  await advance(31000);
  await startAsk();
  assert.equal(status(), "busy");
  assert.equal(holder.current.state.finishing, false);
  assert.equal(api.calls.cancel.length, 0);
});

test("on mount a busy status from someone else is exposed as otherAsk", async () => {
  setupApi({ status: { busy: true, askId: "z", tag: "other", startedAt: "2026-12-25T00:00:00.000Z" } });
  await mount();
  assert.deepEqual(holder.current.otherAsk, { askId: "z", tag: "other", startedAt: "2026-12-25T00:00:00.000Z" });
});

test("'Wait for it' polls every 5 s and sends once, when idle", async () => {
  const api = setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  await mount();
  act(() => holder.current.waitForIdle({ tag: "t", question: "queued?" }));
  assert.equal(holder.current.queued.question, "queued?");
  await advance(5000);
  await advance(5000);
  assert.equal(api.calls.ask.length, 0, "still busy: nothing sent");
  api.status = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(5000);
  assert.equal(api.calls.ask.length, 1);
  assert.equal(api.calls.ask[0].question, "queued?");
  assert.equal(holder.current.queued, null);
  await advance(30000);
  assert.equal(api.calls.ask.length, 1, "sent exactly once");
});

test("the queued question can be cancelled", async () => {
  const api = setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  await mount();
  act(() => holder.current.waitForIdle({ tag: "t", question: "queued?" }));
  act(() => holder.current.cancelWait());
  api.status = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(20000);
  assert.equal(api.calls.ask.length, 0);
  assert.equal(holder.current.queued, null);
});

test("stopOther cancels by id", async () => {
  const api = setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  await mount();
  await act(async () => {
    void holder.current.stopOther("z");
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.calls.cancel, [{ askId: "z" }]);
});

test("clearHistory empties the tag", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  await send(api, "done", { answer: "x", seconds: 1, citationCheck: null });
  act(() => holder.current.clearHistory("t"));
  assert.deepEqual(holder.current.historyFor("t"), []);
  assert.deepEqual(loadHistory("t"), []);
});

test("isAnswering is true from submit until the answer ends", async () => {
  const api = setupApi();
  await mount();
  assert.equal(holder.current.isAnswering, false);
  await startAsk();
  assert.equal(holder.current.isAnswering, true);
  await send(api, "retrieval", RETRIEVAL);
  await send(api, "done", { answer: "x", seconds: 1, citationCheck: null });
  assert.equal(holder.current.isAnswering, false);
});

test("H1: the connection dying after retrieval and tokens ends in an error, not a stuck 'streaming'", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  await send(api, "token", { text: "part of an answer" });
  assert.equal(status(), "streaming");
  assert.equal(holder.current.isAnswering, true);
  await act(async () => {
    api.stream.fail();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(status(), "error");
  assert.equal(holder.current.state.error.code, "API_UNREACHABLE");
  assert.equal(holder.current.isAnswering, false, "the repo switcher and Ask buttons unlock");
  assert.equal(holder.current.state.answer, "part of an answer");
  // Nothing left to stop, and a new question can start at once.
  await act(async () => {
    await holder.current.stop();
  });
  assert.equal(status(), "error");
  await act(async () => {
    holder.current.reset();
  });
  await startAsk({ tag: "t", question: "again?" });
  assert.equal(api.calls.ask.length, 2);
});

test("H1: an event handler bug (a malformed event) ends the ask as an error instead of hanging", async () => {
  const api = setupApi();
  await mount();
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  await send(api, "token", null); // data: null makes the token handler throw
  assert.equal(status(), "error");
  assert.equal(holder.current.isAnswering, false);
});

test("H2: a busy status at load lifts by itself when the other ask ends (polled every 5 s)", async () => {
  const api = setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  await mount();
  assert.equal(holder.current.otherAsk.askId, "z");
  await advance(5000);
  assert.ok(holder.current.otherAsk, "still busy: still blocked");
  api.status = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(5000);
  assert.equal(holder.current.otherAsk, null);
  const before = api.calls.status;
  await advance(30000);
  assert.equal(api.calls.status, before, "polling stops once nothing blocks");
});

test("H2: our own retrieval event clears a stale busy-elsewhere notice", async () => {
  const api = setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  await mount();
  assert.ok(holder.current.otherAsk);
  await startAsk();
  await send(api, "retrieval", RETRIEVAL);
  assert.equal(holder.current.otherAsk, null);
});

test("DI-12 (4): unmounting while a 'Wait for it' probe is in flight schedules no further polls", async () => {
  setupApi({ status: { busy: true, askId: "z", tag: "t", startedAt: "x" } });
  const real = globalThis.fetch;
  let statusCalls = 0;
  let release;
  let hold = false;
  vi.stubGlobal("fetch", (url, init) => {
    if (url === "/api/v1/ask/status") {
      statusCalls++;
      if (hold)
        return new Promise((resolve) => {
          release = () => resolve(new Response(JSON.stringify({ busy: true, askId: "z", tag: "t", startedAt: "x" })));
        });
    }
    return real(url, init);
  });
  const view = await mount();
  act(() => holder.current.waitForIdle({ tag: "t", question: "queued?" }));
  hold = true;
  await advance(5000); // the poll starts and its probe hangs
  view.unmount();
  const before = statusCalls;
  await act(async () => {
    release();
    await vi.advanceTimersByTimeAsync(0);
  });
  await advance(30000);
  assert.equal(statusCalls, before, "no timer was scheduled after unmount");
});
