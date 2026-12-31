import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { useEffect } from "react";
import { act, render, screen } from "@testing-library/react";
import App from "./App.jsx";
import AppProviders from "./AppProviders.jsx";
import Shell from "./Shell.jsx";
import { useAsk } from "./state/useAsk.js";
import { READY, stubApi } from "./test/fakeApi.js";

const enc = new TextEncoder();
const holder = { current: null };
function Probe() {
  const value = useAsk();
  useEffect(() => {
    holder.current = value;
  });
  return <p data-testid="ask-status">{value.state.status}</p>;
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => act(async () => {});
/** Set the hash and let jsdom deliver `hashchange` (it fires on a later task). */
const goto = (hash) =>
  act(async () => {
    window.location.hash = hash;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

test("renders the shell: with a ready repo the default route is Ask", async () => {
  stubApi({ repos: [READY("social-network")] });
  render(<App />);
  await flush();
  assert.ok(screen.getByRole("region", { name: "Conversation" }));
  assert.equal(screen.getByRole("link", { name: "Ask" }).getAttribute("aria-current"), "page");
  assert.equal(screen.getByRole("combobox", { name: "Repository" }).value, "social-network");
});

test("with no ready repo the default route is Repos and the top bar says Repositories", async () => {
  stubApi({ repos: [] });
  render(<App />);
  await flush();
  assert.ok(screen.getByRole("heading", { name: "Your indexed code" }));
  assert.ok(screen.getByRole("heading", { name: "Repositories" }));
  assert.equal(screen.getByRole("link", { name: "Repos" }).getAttribute("aria-current"), "page");
});

test("the hash picks the route and aria-current follows it", async () => {
  stubApi({ repos: [READY("a")] });
  window.location.hash = "#/repos";
  render(<App />);
  await flush();
  assert.ok(screen.getByRole("heading", { name: "Your indexed code" }));
  await goto("#/ask");
  assert.ok(screen.getByRole("region", { name: "Conversation" }));
  assert.equal(screen.getByRole("link", { name: "Ask" }).getAttribute("aria-current"), "page");
});

test("switching routes mid-stream keeps AskProvider mounted: tokens keep arriving and nothing is cancelled", async () => {
  const api = stubApi({ repos: [READY("a")] });
  let stream;
  let signal;
  api.extra = (url, init) => {
    if (url !== "/api/v1/ask") throw new Error(url);
    signal = init.signal;
    return new Response(
      new ReadableStream({
        start(c) {
          stream = (event, data) => c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        },
      }),
    );
  };
  window.location.hash = "#/ask";
  render(
    <AppProviders>
      <Shell />
      <Probe />
    </AppProviders>,
  );
  await flush();
  await act(async () => {
    void holder.current.ask({ tag: "a", question: "why?" });
  });
  await act(async () => stream("retrieval", { askId: "a1", tag: "a", sources: [], warnings: [] }));
  await act(async () => stream("token", { text: "one" }));
  assert.equal(screen.getByTestId("ask-status").textContent, "streaming");

  await goto("#/repos");
  assert.ok(screen.getByRole("heading", { name: "Your indexed code" }));
  await act(async () => stream("token", { text: " two" }));
  assert.equal(holder.current.state.answer, "one two");
  assert.equal(signal.aborted, false);
  assert.ok(screen.getByRole("status", { name: "Answering" }), "the Ask rail item shows the answering dot");

  await goto("#/ask");
  await act(async () => stream("token", { text: " three" }));
  assert.equal(holder.current.state.answer, "one two three");
  assert.equal(signal.aborted, false);
});

test("the Lab route shows its own top bar (no Repositories title, no health pill) and the Lab rail link is current", async () => {
  const api = stubApi({ repos: [READY("a")] });
  api.extra = (url) => {
    if (url === "/api/v1/eval/runs") return new Response(JSON.stringify({ runs: [] }));
    if (url === "/api/v1/eval/dataset")
      return new Response(JSON.stringify({ status: "reviewed", repo: "a", questions: [] }));
    throw new Error(url);
  };
  window.location.hash = "#/lab";
  render(<App />);
  await flush();
  assert.ok(screen.getByRole("heading", { name: "Lab" }));
  assert.equal(screen.queryByRole("heading", { name: "Repositories" }), null);
  assert.ok(screen.getByRole("navigation", { name: "Lab views" }));
  assert.equal(screen.getByRole("link", { name: "Lab" }).getAttribute("aria-current"), "page");
  assert.equal(screen.queryByRole("status", { name: /Ollama|Supabase|Ready/ }), null, "no health pill");
});

test("going Ask -> Lab -> Ask mid-stream keeps the answer streaming and uncancelled", async () => {
  const api = stubApi({ repos: [READY("a")] });
  let stream;
  let signal;
  api.extra = (url, init) => {
    if (url === "/api/v1/eval/runs") return new Response(JSON.stringify({ runs: [] }));
    if (url === "/api/v1/eval/dataset")
      return new Response(JSON.stringify({ status: "reviewed", repo: "a", questions: [] }));
    if (url !== "/api/v1/ask") throw new Error(url);
    signal = init.signal;
    return new Response(
      new ReadableStream({
        start(c) {
          stream = (event, data) => c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        },
      }),
    );
  };
  window.location.hash = "#/ask";
  render(
    <AppProviders>
      <Shell />
      <Probe />
    </AppProviders>,
  );
  await flush();
  await act(async () => {
    void holder.current.ask({ tag: "a", question: "why?" });
  });
  await act(async () => stream("retrieval", { askId: "a1", tag: "a", sources: [], warnings: [] }));
  await act(async () => stream("token", { text: "one" }));
  await goto("#/lab");
  assert.ok(screen.getByRole("heading", { name: "Lab" }));
  await act(async () => stream("token", { text: " two" }));
  assert.equal(holder.current.state.answer, "one two");
  assert.equal(signal.aborted, false);
  await goto("#/ask");
  assert.ok(screen.getByRole("region", { name: "Conversation" }));
  await act(async () => stream("token", { text: " three" }));
  assert.equal(holder.current.state.answer, "one two three");
  assert.equal(signal.aborted, false);
});
