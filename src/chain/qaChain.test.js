import { test } from "node:test";
import assert from "node:assert/strict";
import { Document } from "@langchain/core/documents";
import { FakeListChatModel, FakeRetriever } from "@langchain/core/utils/testing";
import { withLocation } from "./citations.js";
import {
  askQuestionDetailed,
  createAskModel,
  resolveOllamaBaseUrl,
  retrieveWithBreakdown,
  streamAnswer,
} from "./qaChain.js";

const chunk = new Document({ pageContent: "function a() {}", metadata: { source: "a.js", startLine: 3, endLine: 18 } });
const graph = new Document({ pageContent: "File b imports", metadata: { source: "b.js", files: ["b.js", "c.js"] } });

/** Fake model that records the prompt text it was given. */
class RecordingModel extends FakeListChatModel {
  prompts = [];
  async *_streamResponseChunks(messages, options, runManager) {
    this.prompts.push(messages.map((m) => m.content).join("\n"));
    yield* super._streamResponseChunks(messages, options, runManager);
  }
  async _generate(messages, options, runManager) {
    this.prompts.push(messages.map((m) => m.content).join("\n"));
    return super._generate(messages, options, runManager);
  }
}

async function collect(gen) {
  const out = [];
  for await (const t of gen) out.push(t);
  return out;
}

test("streamAnswer yields tokens that concatenate to the response", async () => {
  const llm = new RecordingModel({ responses: ["Hello world"] });
  const tokens = await collect(streamAnswer({ question: "q", docs: [chunk].map(withLocation), llm }));
  assert.ok(tokens.length > 1);
  assert.equal(tokens.join(""), "Hello world");
});

test("streamAnswer renders File headers with and without a line range", async () => {
  const llm = new RecordingModel({ responses: ["ok"] });
  await collect(streamAnswer({ question: "q", docs: [chunk, graph].map(withLocation), llm }));
  assert.match(llm.prompts[0], /File: a\.js \(lines 3-18\)/);
  assert.match(llm.prompts[0], /File: b\.js\n/);
});

test("streamAnswer stops on abort", async () => {
  const llm = new FakeListChatModel({ responses: ["a long response that streams"], sleep: 5 });
  const controller = new AbortController();
  const tokens = [];
  // LangChain raises an abort error once the signal fires; either that or a
  // silent end is fine, what matters is that the stream stops early.
  try {
    for await (const t of streamAnswer({
      question: "q",
      docs: [chunk].map(withLocation),
      llm,
      signal: controller.signal,
    })) {
      tokens.push(t);
      if (tokens.length === 3) controller.abort();
    }
  } catch (err) {
    assert.match(err.message, /abort/i);
  }
  assert.ok(tokens.length >= 3 && tokens.length < "a long response that streams".length);
});

test("askQuestionDetailed with injected retriever and llm returns answer and located context", async () => {
  const { answer, context } = await askQuestionDetailed("q", "tag", {
    retriever: new FakeRetriever({ output: [chunk, graph] }),
    llm: new FakeListChatModel({ responses: ["the answer"] }),
  });
  assert.equal(answer, "the answer");
  assert.equal(context.length, 2);
  assert.equal(context[0].metadata.location, " (lines 3-18)");
  assert.equal(context[1].metadata.location, "");
});

test("retrieveWithBreakdown attributes sources using retrievers from retrieverFor", async () => {
  const outputs = { hybrid: [chunk, graph], vector: [chunk], graph: [graph] };
  const modes = [];
  const { docs, sources, graphEmpty } = await retrieveWithBreakdown("q", "tag", {
    retrieverFor: (mode) => (modes.push(mode), new FakeRetriever({ output: outputs[mode] })),
  });
  assert.deepEqual(modes.sort(), ["graph", "hybrid", "vector"]);
  assert.equal(docs[0].metadata.location, " (lines 3-18)");
  assert.deepEqual(
    sources.map((s) => s.retrievers),
    [["vector"], ["graph"]],
  );
  assert.equal(graphEmpty, false);
});

test("retrieveWithBreakdown reports graphEmpty for a purely semantic question", async () => {
  const outputs = { hybrid: [chunk], vector: [chunk], graph: [] };
  const r = await retrieveWithBreakdown("q", "tag", { retrieverFor: (m) => new FakeRetriever({ output: outputs[m] }) });
  assert.equal(r.graphEmpty, true);
});

/** A fetch that never resolves until its signal aborts, like a long prompt evaluation. */
function hangingFetch(seen) {
  return (url, init) =>
    new Promise((_, reject) => {
      seen.push(init.signal);
      init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
}

test("createAskModel: aborting the ask signal rejects a pending Ollama fetch within 1s", async () => {
  const seen = [];
  const controller = new AbortController();
  const model = createAskModel({ signal: controller.signal, baseFetch: hangingFetch(seen) });
  const pending = model.client.fetch("http://x/api/chat", {});
  const settled = pending.then(
    () => "resolved",
    (e) => e.message,
  );
  controller.abort();
  const result = await Promise.race([settled, new Promise((r) => setTimeout(() => r("timeout"), 1000))]);
  assert.equal(result, "aborted");
  assert.equal(seen.length, 1);
});

test("createAskModel: a never-aborted signal leaves the fetch pending", async () => {
  const controller = new AbortController();
  const model = createAskModel({ signal: controller.signal, baseFetch: hangingFetch([]) });
  const pending = model.client.fetch("http://x/api/chat", {}).then(
    () => "resolved",
    () => "rejected",
  );
  const result = await Promise.race([pending, new Promise((r) => setTimeout(() => r("pending"), 150))]);
  assert.equal(result, "pending");
  controller.abort(); // let the test finish cleanly
});

test("resolveOllamaBaseUrl uses OLLAMA_BASE_URL or the default", () => {
  const old = process.env.OLLAMA_BASE_URL;
  try {
    delete process.env.OLLAMA_BASE_URL;
    assert.equal(resolveOllamaBaseUrl(), "http://127.0.0.1:11434");
    process.env.OLLAMA_BASE_URL = "http://example:1234";
    assert.equal(resolveOllamaBaseUrl(), "http://example:1234");
  } finally {
    if (old === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = old;
  }
});
