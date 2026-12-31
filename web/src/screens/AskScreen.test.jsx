import { useState } from "react";
import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import AppProviders from "../AppProviders.jsx";
import { HEALTH_OK, READY, stubApi } from "../test/fakeApi.js";
import RepoSwitcher from "../components/RepoSwitcher.jsx";
import AskScreen from "./AskScreen.jsx";

const enc = new TextEncoder();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const envelope = (code, extra = {}) => ({ error: { code, message: `${code} message`, hint: null, ...extra } });

/** Scripted `/ask` stream: `api.send(event, data)`; plus extra GET routes via `routes`. */
function scripted(repos = [READY("t")], routes = {}) {
  const api = stubApi({ repos });
  api.asks = [];
  api.stream = null;
  api.signal = null;
  api.cancels = [];
  api.askResponse = null; // set to a function to answer the next POST /ask with a custom Response
  api.extra = (url, init) => {
    if (url === "/api/v1/ask/cancel") {
      api.cancels.push(JSON.parse(init.body));
      return json({ cancelled: true });
    }
    if (url === "/api/v1/ask") {
      api.asks.push(JSON.parse(init.body));
      api.signal = init.signal;
      if (api.askResponse) return api.askResponse();
      let controller;
      const body = new ReadableStream({
        start(c) {
          controller = c;
        },
      });
      api.stream = {
        send: (event, data) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
        ping: () => controller.enqueue(enc.encode(": ping\n\n")),
      };
      return new Response(body);
    }
    if (routes[url]) return routes[url](url, init);
    return json(envelope("NOT_FOUND"), 404);
  };
  api.send = (event, data) =>
    act(async () => {
      api.stream.send(event, data);
      await vi.advanceTimersByTimeAsync(0);
    });
  return api;
}

const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));
const advance = (ms) => act(async () => vi.advanceTimersByTimeAsync(ms));
const textbox = () => screen.getByRole("textbox", { name: "Question" });
const type = (text) => fireEvent.change(textbox(), { target: { value: text } });
const submit = () => fireEvent.keyDown(textbox(), { key: "Enter", ctrlKey: true });
async function ask(text) {
  type(text);
  await act(async () => {
    submit();
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function mount() {
  window.location.hash = "#/ask";
  render(
    <AppProviders>
      <AskScreen />
    </AppProviders>,
  );
  await flush();
}

const SOURCES = [
  { rank: 1, source: "middleware/auth.js", startLine: 3, endLine: 18, location: " (lines 3-18)", files: null, surfacedFiles: ["middleware/auth.js"], retrievers: ["vector"], vectorRank: 1, graphRank: null, kind: "chunk", preview: "const protect", text: "BIG" },
  { rank: 2, source: "routes/post.js", startLine: null, endLine: null, location: "", files: ["routes/post.js", "routes/like.js"], surfacedFiles: ["routes/post.js", "routes/like.js"], retrievers: ["graph"], vectorRank: null, graphRank: 1, kind: "graph", preview: "protect is used", text: "BIG" },
]; // prettier-ignore
const RETRIEVAL = { askId: "a1", tag: "t", promptVersion: "cited", sources: SOURCES, surfacedFiles: [], warnings: [] };
const GOOD_CHECK = {
  files: [{ token: "auth.js", resolved: "middleware/auth.js", grounded: true }],
  nonexistentFiles: [],
  ungroundedFiles: [],
  lineCites: [{ file: "middleware/auth.js", a: 3, b: 18, valid: true }],
  invalidLineCites: [],
  unattributedLineCites: 0,
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("first question: starters fill the composer and do not send (Q23)", async () => {
  const api = scripted();
  await mount();
  assert.ok(screen.getByRole("heading", { name: "What would you like to know about t?" }));
  fireEvent.click(screen.getByRole("button", { name: "What does this project do?" }));
  assert.equal(textbox().value, "What does this project do?");
  assert.equal(api.asks.length, 0);
});

test("a fourth starter is built from the graph", async () => {
  scripted([READY("t")], {
    "/api/v1/repos/t/files": () => json({ tag: "t", files: ["src/a.js"] }),
    "/api/v1/repos/t/graph?file=src%2Fa.js": () => json({ symbolsInFile: [{ name: "protect", file: "src/a.js" }] }),
  });
  await mount();
  assert.ok(screen.getByRole("button", { name: "What calls protect?" }));
});

test("with no ready repo the screen invites indexing", async () => {
  scripted([]);
  await mount();
  assert.ok(screen.getByRole("heading", { name: "Point Cortex at a codebase" }));
  fireEvent.click(screen.getByRole("button", { name: "Index your first repo" }));
  assert.equal(window.location.hash, "#/repos");
});

test("Ctrl+Enter sends; the empty composer cannot send", async () => {
  const api = scripted();
  await mount();
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true);
  await act(async () => submit());
  assert.equal(api.asks.length, 0);
  await ask("why?");
  assert.deepEqual(api.asks, [{ tag: "t", question: "why?", promptVersion: "cited" }]);
  assert.equal(textbox().value, "", "composer clears on send");
});

test("the legacy prompt is sent when chosen", async () => {
  const api = scripted();
  await mount();
  fireEvent.change(screen.getByRole("combobox", { name: "Prompt" }), { target: { value: "legacy" } });
  await ask("why?");
  assert.equal(api.asks[0].promptVersion, "legacy");
});

test("a scripted stream walks searching, reading, writing and the finished answer", async () => {
  const api = scripted();
  await mount();
  await ask("What does protect do?");
  assert.ok(screen.getByText("What does protect do?"));
  assert.ok(screen.getByText("Looking through the code…"));
  assert.ok(screen.getByText("0:00"));
  await advance(4000);
  assert.ok(screen.getByText("0:04"));
  assert.equal(screen.getByRole("textbox", { name: "Question" }).value, "");
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true, "composer locked while answering");

  await api.send("retrieval", RETRIEVAL);
  assert.ok(screen.getByText("Reading 2 sources…"));
  assert.ok(screen.getByRole("button", { name: "Stop" }));

  await api.send("token", { text: "protect checks the " });
  assert.ok(screen.getByText("Writing the answer…"));
  assert.ok(screen.getByText(/protect checks the/));

  await api.send("done", {
    answer: "protect checks the token in auth.js lines 3-18.",
    seconds: 509,
    citationCheck: GOOD_CHECK,
  });
  assert.ok(screen.getByText("answered in 8 min 29 s"));
  assert.ok(screen.getByRole("button", { name: "auth.js:3-18" }));
  assert.ok(screen.getByText("The citation points to code the answer was based on"));
  assert.ok(screen.getByText("2 found · vector + graph"));
  assert.equal(screen.queryByText("Writing the answer…"), null);
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true, "empty draft: still disabled");
});

const fileBody = (path, count = 20) => ({
  path,
  language: "javascript",
  totalLines: count,
  startLine: 1,
  endLine: count,
  lines: Array.from({ length: count }, (_, i) => ({ n: i + 1, text: `line ${i + 1}` })),
  stale: null,
  indexedAt: null,
});

test("chips and source rows report the selection for the code viewer", async () => {
  const api = scripted([READY("t")], {
    "/api/v1/repos/t/file?path=middleware%2Fauth.js": () => json(fileBody("middleware/auth.js")),
    "/api/v1/repos/t/file?path=routes%2Fpost.js": () => json(fileBody("routes/post.js")),
  });
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await api.send("done", { answer: "see auth.js lines 3-18", seconds: 5, citationCheck: GOOD_CHECK });
  fireEvent.click(screen.getByRole("button", { name: "auth.js:3-18" }));
  await flush();
  const viewer = screen.getByRole("region", { name: "Code viewer" });
  assert.ok(within(viewer).getByTitle("middleware/auth.js"));
  assert.ok(within(viewer).getByText("lines 3-18 cited"));
  fireEvent.click(screen.getByRole("button", { name: "routes/post.js" }));
  await flush();
  assert.ok(within(viewer).getByTitle("routes/post.js"));
});

test("citation banner variants and the attach-folder prompt", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await api.send("done", {
    answer: "see ghost.js",
    seconds: 5,
    citationCheck: {
      ...GOOD_CHECK,
      files: [{ token: "ghost.js", resolved: null, grounded: false }],
      nonexistentFiles: ["ghost.js"],
      lineCites: [],
    },
  });
  assert.match(document.querySelector('[data-variant="danger"]').textContent, /ghost\.js/);
});

test("null citation check with NO_REPO_ROOT: answer shown, attach prompt, chips from the sources", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await api.send("done", { answer: "plain answer", seconds: 2, citationCheck: null, reason: "NO_REPO_ROOT" });
  assert.ok(screen.getByText("plain answer"));
  assert.ok(screen.getByText("Attach the folder to check citations and open the code"));
  assert.ok(screen.getByRole("button", { name: "auth.js:3-18" }));
  fireEvent.click(screen.getByRole("button", { name: "Attach folder" }));
  assert.equal(window.location.hash, "#/repos");
});

test("PARTIAL_INDEX adds the incomplete-index line", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", { ...RETRIEVAL, warnings: ["PARTIAL_INDEX"] });
  await api.send("done", { answer: "a", seconds: 1, citationCheck: null });
  assert.ok(screen.getByText("This index is incomplete — re-index it on Repos"));
});

test("history persists per tag and Clear chat empties it (Q17)", async () => {
  const api = scripted();
  await mount();
  await ask("first question");
  await api.send("retrieval", RETRIEVAL);
  await api.send("done", { answer: "first answer", seconds: 1, citationCheck: null });
  assert.equal(JSON.parse(localStorage.getItem("cortex.history.t")).length, 1);
  assert.equal(screen.queryByRole("heading", { name: /What would you like to know/ }), null);
  fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));
  assert.equal(localStorage.getItem("cortex.history.t"), null);
  assert.equal(screen.queryByText("first answer"), null);
  assert.ok(screen.getByRole("heading", { name: "What would you like to know about t?" }));
});

test("Stop after retrieval: stopped card with the accurate copy (Q24), sources kept, Ask again / Edit question", async () => {
  const api = scripted();
  await mount();
  await ask("why?");
  await api.send("retrieval", RETRIEVAL);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.cancels, [{ askId: "a1" }]);
  await api.send("error", { code: "CANCELLED", message: "The answer was cancelled.", hint: null });
  assert.ok(screen.getByText("You stopped this answer"));
  const copy = screen.getByText(/Cortex is ready for a new question/).textContent;
  assert.match(copy, /Ollama may stay busy for up to a minute/);
  assert.doesNotMatch(copy, /Nothing else is running/);
  assert.ok(screen.getByText("2 found · vector + graph"));

  fireEvent.click(screen.getByRole("button", { name: "Edit question" }));
  assert.equal(textbox().value, "why?");
  assert.equal(screen.queryByText("You stopped this answer"), null);
});

test("Ask again after a stop re-sends the same question", async () => {
  const api = scripted();
  await mount();
  await ask("why?");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.ok(screen.getByText("You stopped this answer"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.asks.length, 2);
  assert.equal(api.asks[1].question, "why?");
});

test("BUSY card: another question started N min ago on <tag>; quotes the question only if this browser started it (Q20)", async () => {
  const api = scripted();
  const started = new Date(Date.now() - 2 * 60000 - 5000).toISOString();
  api.askResponse = () =>
    json(envelope("BUSY", { details: { tag: "other-tag", askId: "zz", startedAt: started } }), 409);
  await mount();
  await ask("mine");
  assert.ok(screen.getByText("Another question is being answered"));
  const body = screen.getByText(/Cortex answers one question at a time/).textContent;
  assert.match(body, /2 min ago on other-tag/);
  assert.doesNotMatch(body, /“/);
  assert.ok(screen.getByRole("button", { name: "Wait for it" }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Stop that one" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.cancels, [{ askId: "zz" }]);
});

test("BUSY card quotes the question when it was started from this browser", async () => {
  const api = scripted();
  localStorage.setItem("cortex.lastAsk", JSON.stringify({ askId: "zz", question: "what is protect?" }));
  api.askResponse = () =>
    json(envelope("BUSY", { details: { tag: "t", askId: "zz", startedAt: new Date().toISOString() } }), 409);
  await mount();
  await ask("mine");
  assert.match(screen.getByText(/Cortex answers one question at a time/).textContent, /“what is protect\?” started/);
});

test("'Wait for it' queues the question and sends it once the other ask is done", async () => {
  const api = scripted();
  api.askResponse = () =>
    json(envelope("BUSY", { details: { tag: "t", askId: "zz", startedAt: new Date().toISOString() } }), 409);
  await mount();
  await ask("queued question");
  api.askStatus = { busy: true, askId: "zz", tag: "t", startedAt: "x" };
  fireEvent.click(screen.getByRole("button", { name: "Wait for it" }));
  assert.ok(screen.getByText(/Waiting for it to finish/));
  api.askResponse = null;
  api.askStatus = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(5000);
  assert.equal(api.asks.at(-1).question, "queued question");
});

test("a BUSY right after our own Stop before retrieval says 'Finishing the stopped question', not a failure (fact 16)", async () => {
  const api = scripted();
  await mount();
  await ask("first");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.cancels, [], "no cancel before retrieval");
  api.askResponse = () =>
    json(envelope("BUSY", { details: { tag: "t", askId: "held", startedAt: new Date().toISOString() } }), 409);
  fireEvent.click(screen.getByRole("button", { name: "Edit question" }));
  await act(async () => {
    submit();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.ok(screen.getByText("Finishing the stopped question"));
  assert.equal(screen.queryByText("Another question is being answered"), null);
});

test("Ollama down: danger card with a copyable command and Check again (health re-probe)", async () => {
  const api = scripted();
  api.askResponse = () => json(envelope("OLLAMA_UNAVAILABLE"), 503);
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
  await mount();
  await ask("q");
  assert.ok(screen.getByText("Ollama isn't running"));
  assert.ok(screen.getByText("$ ollama serve"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy command ollama serve" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(navigator.clipboard.writeText.mock.calls[0][0], "ollama serve");
  const before = api.calls.filter((u) => u === "/api/v1/health").length;
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.calls.filter((u) => u === "/api/v1/health").length, before + 1);
  assert.deepEqual(api.health, HEALTH_OK);
});

test("a missing model shows the pull command", async () => {
  const api = scripted();
  api.askResponse = () => json(envelope("MODEL_MISSING", { details: { model: "llama3.1:8b" } }), 503);
  await mount();
  await ask("q");
  assert.ok(screen.getByText("Model llama3.1:8b isn't pulled"));
  assert.ok(screen.getByText("$ ollama pull llama3.1:8b"));
});

test("Supabase transient: plain try-again card with no attempt counter (Q21)", async () => {
  const api = scripted();
  api.askResponse = () => json(envelope("SUPABASE_TRANSIENT"), 503);
  await mount();
  await ask("q");
  assert.ok(screen.getByText("Supabase didn't answer — try again"));
  assert.equal(screen.queryByText(/Attempt \d of \d/), null);
  await act(async () => {
    api.askResponse = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.asks.length, 2);
});

test("an unknown error code falls back to the API's message and hint", async () => {
  const api = scripted();
  api.askResponse = () =>
    json({ error: { code: "SOMETHING_NEW", message: "Brand new failure.", hint: "Do the thing." } }, 500);
  await mount();
  await ask("q");
  assert.ok(screen.getByText("Brand new failure."));
  assert.ok(screen.getByText("Do the thing."));
});

test("TAG_INDEXING replaces the composer with the indexing bar", async () => {
  const api = scripted();
  api.askResponse = () => json(envelope("TAG_INDEXING"), 409);
  await mount();
  await ask("q");
  assert.ok(screen.getByText("t is being indexed — you can ask once it finishes"));
  assert.equal(screen.queryByRole("textbox", { name: "Question" }), null);
});

test("silence for 60 s -> Lost contact; Check again then Ask again when idle", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await advance(61000);
  assert.ok(screen.getByText("Lost contact with Cortex"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.ok(screen.getByRole("button", { name: "Ask again" }));
});

test("DI-12 (3): the lost card says Cortex closed the connection (the abort cancels the ask), not that it may still run", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await advance(61000);
  assert.ok(screen.getByText("No news from the API for a minute. Cortex stopped waiting and closed the connection."));
  assert.equal(screen.queryByText(/may still be running/), null);
});

test("DI-12 (2): a new ask resets 'checked', so a later lost card offers Check again once more", async () => {
  const api = scripted();
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await advance(61000);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(screen.queryByRole("button", { name: "Check again" }), null, "checked: Ask again is offered");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  await api.send("retrieval", RETRIEVAL);
  await advance(61000);
  assert.ok(screen.getByText("Lost contact with Cortex"));
  assert.ok(screen.getByRole("button", { name: "Check again" }));
});

test("the 2000-character limit blocks sending and shows the counter", async () => {
  const api = scripted();
  await mount();
  type("x".repeat(1900));
  assert.ok(screen.getByText("1900/2000"));
  type("x".repeat(2001));
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true);
  await act(async () => submit());
  assert.equal(api.asks.length, 0);
});

test("reload while another ask runs shows the busy banner and disables sending", async () => {
  const api = scripted();
  api.askStatus = { busy: true, askId: "zz", tag: "t", startedAt: new Date().toISOString() };
  await mount();
  assert.ok(screen.getByText("Another question is being answered"));
  type("q");
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true);
});

test("the file browser (#/ask?files) lists files and picking one opens it in the viewer", async () => {
  scripted([READY("t")], {
    "/api/v1/repos/t/files": () => json({ tag: "t", files: ["src/a.js", "src/b.js"] }),
    "/api/v1/repos/t/file?path=src%2Fb.js": () => json(fileBody("src/b.js")),
  });
  window.location.hash = "#/ask?files";
  render(
    <AppProviders>
      <AskScreen />
    </AppProviders>,
  );
  await flush();
  const viewer = screen.getByRole("region", { name: "Code viewer" });
  fireEvent.click(within(viewer).getByRole("button", { name: "src/b.js" }));
  await flush();
  assert.ok(within(viewer).getByTitle("src/b.js"));
  assert.ok(within(viewer).getByText("whole file"));
  assert.equal(within(viewer).queryByRole("searchbox"), null);
});

test("#/ask?file=<path> (the Lab's Open in Ask) opens that file in the viewer, once, and not the file list", async () => {
  const api = scripted([READY("t")], {
    "/api/v1/repos/t/file?path=routes%2Ffiles.js": () => json(fileBody("routes/files.js")),
    "/api/v1/repos/t/graph?file=routes%2Ffiles.js": () => json({ symbolsInFile: [], imports: [], importers: [], warnings: [] }),
  });
  window.location.hash = "#/ask?file=routes%2Ffiles.js";
  render(
    <AppProviders>
      <AskScreen />
    </AppProviders>,
  );
  await flush();
  const viewer = screen.getByRole("region", { name: "Code viewer" });
  assert.ok(within(viewer).getByTitle("routes/files.js"));
  assert.equal(api.calls.filter((u) => u.includes("/file?path=")).length, 1);
  assert.equal(within(viewer).queryByRole("searchbox"), null, "a path containing 'files' must not open the file list");
}); // prettier-ignore

test("only a bare ?files flag opens the file list: other parameters that merely contain 'files' do not", async () => {
  scripted([READY("t")], { "/api/v1/repos/t/files": () => json({ tag: "t", files: ["src/a.js"] }) });
  window.location.hash = "#/ask?note=profiles";
  render(
    <AppProviders>
      <AskScreen />
    </AppProviders>,
  );
  await flush();
  const viewer = screen.getByRole("region", { name: "Code viewer" });
  assert.equal(within(viewer).queryByRole("searchbox"), null, "no file list");
  assert.ok(within(viewer).getByRole("button", { name: "Browse files" }));
});

test("opening a citation drives the graph panel; a function button in the viewer sets the symbol directly", async () => {
  const api = scripted([READY("t")], {
    "/api/v1/repos/t/file?path=middleware%2Fauth.js": () => json(fileBody("middleware/auth.js")),
    "/api/v1/repos/t/graph?file=middleware%2Fauth.js": () =>
      json({
        symbolsInFile: [{ name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 }],
        imports: [],
        importers: [],
        warnings: [],
      }),
    "/api/v1/repos/t/graph?symbol=protect": () =>
      json({
        symbol: "protect",
        definitions: [{ name: "protect", file: "middleware/auth.js", startLine: 3, endLine: 18 }],
        ambiguous: false,
        callers: [{ file: "routes/post.js", line: 9, scope: "r" }],
        callees: [],
        warnings: [],
      }),
  });
  await mount();
  await ask("q");
  await api.send("retrieval", RETRIEVAL);
  await api.send("done", { answer: "see auth.js", seconds: 5, citationCheck: GOOD_CHECK });
  fireEvent.click(screen.getByRole("button", { name: "auth.js:3-18" }));
  await flush();
  const graph = screen.getByRole("region", { name: "Graph panel" });
  assert.ok(within(graph).getByRole("heading", { name: "protect" }));
  assert.ok(within(graph).getByRole("button", { name: /routes\/post\.js/ }));
});

test("H2: Ask re-enables after the other ask ends: 'Check again' looks right away", async () => {
  const api = scripted();
  api.askStatus = { busy: true, askId: "zz", tag: "t", startedAt: new Date().toISOString() };
  await mount();
  type("q");
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true);
  api.askStatus = { busy: false, askId: null, tag: null, startedAt: null };
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(screen.queryByText("Another question is being answered"), null);
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, false);
});

test("H2: without pressing anything the lock lifts within five seconds of the other ask ending", async () => {
  const api = scripted();
  api.askStatus = { busy: true, askId: "zz", tag: "t", startedAt: new Date().toISOString() };
  await mount();
  type("q");
  await advance(5000);
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, true, "still busy");
  api.askStatus = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(5000);
  assert.equal(screen.getByRole("button", { name: "Ask" }).disabled, false);
  assert.equal(screen.queryByText("Another question is being answered"), null);
});

test("H2: Stop -> Ask again (BUSY, finishing) recovers once the server frees the lock", async () => {
  const api = scripted();
  await mount();
  await ask("first");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  // The server still holds the lock of the stopped question.
  api.askResponse = () =>
    json(envelope("BUSY", { details: { tag: "t", askId: "held", startedAt: new Date().toISOString() } }), 409);
  api.askStatus = { busy: true, askId: "held", tag: "t", startedAt: new Date().toISOString() };
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.ok(screen.getByText("Finishing the stopped question"));
  // The lock is released a few seconds later; no page reload needed.
  api.askResponse = null;
  api.askStatus = { busy: false, askId: null, tag: null, startedAt: null };
  await advance(5000);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.asks.length, 3, "the retry reached the API");
  assert.ok(screen.getByText("Looking through the code…"));
});

// "Open in Ask" links carry the tag (S1): `#/ask?tag=<tag>&file=<path>`.
const LINK_ROUTES = {
  "/api/v1/repos/social-network/file?path=routes%2Ffiles.js": () => json(fileBody("routes/files.js")),
  "/api/v1/repos/social-network/graph?file=routes%2Ffiles.js": () =>
    json({ symbolsInFile: [], imports: [], importers: [], warnings: [] }),
  "/api/v1/repos/a/file?path=routes%2Ffiles.js": () => json(fileBody("routes/files.js")),
  "/api/v1/repos/a/graph?file=routes%2Ffiles.js": () =>
    json({ symbolsInFile: [], imports: [], importers: [], warnings: [] }),
};
const LINK = "#/ask?tag=social-network&file=routes%2Ffiles.js";
async function mountAt(hash, ui = <AskScreen />) {
  window.location.hash = hash;
  render(<AppProviders>{ui}</AppProviders>);
  await flush();
}
const viewer = () => screen.getByRole("region", { name: "Code viewer" });
const fileCalls = (api) => api.calls.filter((u) => u.includes("/file?path="));

test("S1: a tagged link selects its repo once repos have loaded, and opens the file there", async () => {
  localStorage.setItem("cortex.selectedTag", "a");
  const api = scripted([READY("a"), READY("social-network")], LINK_ROUTES);
  await mountAt(LINK);
  assert.ok(within(viewer()).getByTitle("routes/files.js"));
  assert.equal(localStorage.getItem("cortex.selectedTag"), "social-network");
  assert.ok(screen.getByRole("heading", { name: "What would you like to know about social-network?" }));
  assert.deepEqual(fileCalls(api), ["/api/v1/repos/social-network/file?path=routes%2Ffiles.js"], "never against a");
  assert.equal(screen.queryByText(/That link is for/), null);
});

test("S1: the link's tag is already selected: the file opens, no note", async () => {
  localStorage.setItem("cortex.selectedTag", "social-network");
  scripted([READY("a"), READY("social-network")], LINK_ROUTES);
  await mountAt(LINK);
  assert.ok(within(viewer()).getByTitle("routes/files.js"));
  assert.equal(screen.queryByText(/That link is for/), null);
});

test("S1: an unknown tag keeps the current repo, opens no file and says so", async () => {
  const api = scripted([READY("a")], LINK_ROUTES);
  await mountAt(LINK);
  assert.ok(screen.getByText("That link is for social-network, which isn't registered here"));
  assert.equal(fileCalls(api).length, 0);
  assert.equal(within(viewer()).queryByTitle("routes/files.js"), null);
  assert.ok(screen.getByRole("heading", { name: "What would you like to know about a?" }));
});

test("S1: a tag that is still indexing keeps the current repo, opens no file and says why", async () => {
  const api = scripted([READY("a"), READY("social-network", { state: "partial" })], LINK_ROUTES);
  await mountAt(LINK);
  assert.ok(screen.getByText("That link is for social-network; Ask works once its index is ready"));
  assert.equal(fileCalls(api).length, 0);
  assert.ok(screen.getByRole("heading", { name: "What would you like to know about a?" }));
});

function Remountable() {
  const [n, setN] = useState(0);
  return (
    <>
      <button onClick={() => setN(n + 1)}>remount</button>
      <AskScreen key={n} />
    </>
  );
}

test("S1/PR1: an answer running on another repo blocks the switch; the file stays closed and the note says why", async () => {
  localStorage.setItem("cortex.selectedTag", "a");
  const api = scripted([READY("a"), READY("social-network")], LINK_ROUTES);
  await mountAt("#/ask", <Remountable />);
  await ask("q");
  assert.equal(api.asks.length, 1);
  window.location.hash = LINK;
  fireEvent.click(screen.getByRole("button", { name: "remount" }));
  await flush();
  assert.equal(localStorage.getItem("cortex.selectedTag"), "a", "no switch mid-answer");
  assert.ok(
    screen.getByText("That link is for social-network. Wait for the answer on a or stop it, then open the link again"),
  );
  assert.equal(fileCalls(api).length, 0);
});

test("S1/PR1: an answer running on the link's own repo does not block it", async () => {
  localStorage.setItem("cortex.selectedTag", "social-network");
  const api = scripted([READY("a"), READY("social-network")], LINK_ROUTES);
  await mountAt("#/ask", <Remountable />);
  await ask("q");
  window.location.hash = LINK;
  fireEvent.click(screen.getByRole("button", { name: "remount" }));
  await flush();
  assert.ok(within(viewer()).getByTitle("routes/files.js"));
  assert.equal(screen.queryByText(/That link is for/), null);
  assert.equal(api.asks.length, 1);
});

test("S1: switching repos after a link hides the link's file for the other repo", async () => {
  localStorage.setItem("cortex.selectedTag", "a");
  const api = scripted([READY("a"), READY("social-network")], LINK_ROUTES);
  await mountAt(
    LINK,
    <>
      <RepoSwitcher />
      <AskScreen />
    </>,
  );
  assert.ok(within(viewer()).getByTitle("routes/files.js"));
  const before = fileCalls(api).length;
  fireEvent.change(screen.getByLabelText("Repository"), { target: { value: "a" } });
  await flush();
  assert.equal(within(viewer()).queryByTitle("routes/files.js"), null);
  assert.equal(fileCalls(api).length, before, "no request for the file against the other repo");
});
