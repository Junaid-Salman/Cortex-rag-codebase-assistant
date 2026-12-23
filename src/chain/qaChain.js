import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { RunnableLambda } from "@langchain/core/runnables";
import { createStuffDocumentsChain } from "@langchain/classic/chains/combine_documents";
import { createRetrievalChain } from "@langchain/classic/chains/retrieval";
import { buildRetriever } from "../retrieval/buildRetriever.js";
import { getPrompts } from "./prompts.js";
import { withLocation } from "./citations.js";
import { attributeSources } from "./sources.js";

const MODEL = "llama3.1:8b";

/**
 * Prompt + stuff-documents chain, shared by the blocking and streaming paths
 * so both use exactly the same prompts.
 *
 * @param {{ llm: import("@langchain/core/language_models/chat_models").BaseChatModel, promptVersion?: "legacy" | "cited" }} options
 */
export async function buildAnswerChain({ llm, promptVersion = "cited" }) {
  const { prompt, documentPrompt } = getPrompts(promptVersion);
  return createStuffDocumentsChain({ llm, prompt, documentPrompt });
}

/**
 * Ask a question against a previously indexed repo and also return the
 * retrieved context, so callers (e.g. the answer review) can check the
 * answer against exactly what the model was shown.
 *
 * @param {string} question - the natural-language question
 * @param {string} repoName - which repo's chunks to search (matches metadata.repo from indexing)
 * @param {{ promptVersion?: "legacy" | "cited", retriever?: import("@langchain/core/retrievers").BaseRetriever, llm?: import("@langchain/core/language_models/chat_models").BaseChatModel }} [options]
 *   `retriever` / `llm` are injectable for tests; defaults are the real ones.
 * @returns {Promise<{ answer: string, context: import("@langchain/core/documents").Document[] }>}
 */
export async function askQuestionDetailed(question, repoName, { promptVersion = "cited", retriever, llm } = {}) {
  // Vector search + graph lookup (see buildRetriever for the pieces), then
  // label each document with its line range for the citation prompt.
  const base = retriever ?? buildRetriever(repoName, { mode: "hybrid", k: 5 });
  const labelled = base.pipe(RunnableLambda.from((docs) => docs.map(withLocation)));

  const combineDocsChain = await buildAnswerChain({ llm: llm ?? new ChatOllama({ model: MODEL }), promptVersion });
  const chain = await createRetrievalChain({ retriever: labelled, combineDocsChain });

  const result = await chain.invoke({ input: question });
  return { answer: result.answer, context: result.context };
}

/**
 * Ask a question and return just the answer text (used by the CLI).
 *
 * @param {string} question
 * @param {string} repoName
 */
export async function askQuestion(question, repoName) {
  const { answer } = await askQuestionDetailed(question, repoName);
  return answer;
}

/**
 * Retrieve for the API: the hybrid result the model will see (through
 * `withLocation`, untruncated as in the CLI) plus a per-source breakdown of
 * which retriever found it. Vector and graph run again on their own, in
 * parallel with hybrid; retrievers still come only from `buildRetriever`.
 *
 * @param {string} question
 * @param {string} tag
 * @param {{ k?: number, retrieverFor?: (mode: "hybrid"|"vector"|"graph") => import("@langchain/core/retrievers").BaseRetriever }} [options]
 */
export async function retrieveWithBreakdown(
  question,
  tag,
  { k = 5, retrieverFor = (mode) => buildRetriever(tag, { mode, k }) } = {},
) {
  const [hybridRaw, vector, graph] = await Promise.all([
    retrieverFor("hybrid").invoke(question),
    retrieverFor("vector").invoke(question),
    retrieverFor("graph").invoke(question),
  ]);
  const docs = hybridRaw.map(withLocation);
  return { docs, sources: attributeSources({ hybrid: docs, vector, graph }), graphEmpty: graph.length === 0 };
}

/**
 * Stream the answer for already-retrieved docs, token by token. `docs` must have
 * gone through `withLocation` (as `retrieveWithBreakdown` returns them).
 *
 * @param {{ question: string, docs: import("@langchain/core/documents").Document[], promptVersion?: "legacy" | "cited", llm: import("@langchain/core/language_models/chat_models").BaseChatModel, signal?: AbortSignal }} options
 * Stops early when `signal` aborts (LangChain then throws an abort error; callers map it to CANCELLED).
 * Stops early when `signal` aborts (LangChain then throws an abort error; callers map it to CANCELLED).
 * @returns {AsyncGenerator<string>}
 */
export async function* streamAnswer({ question, docs, promptVersion = "cited", llm, signal }) {
  const chain = await buildAnswerChain({ llm, promptVersion });
  const stream = await chain.stream({ input: question, context: docs }, { signal });
  for await (const token of stream) {
    if (signal?.aborted) return;
    yield token;
  }
}

/** Same resolution `ChatOllama` uses, so the health probe checks the server the model will call. */
export function resolveOllamaBaseUrl() {
  return process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
}

/** Abort when any of the given signals aborts (AbortSignal.any needs Node 20.3; the runtime supports 18). */
function anySignal(signals) {
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

/**
 * A per-ask chat model whose HTTP requests abort with `signal`. `ChatOllama`
 * only checks its signal when a chunk arrives, so cancelling during prompt
 * evaluation (minutes on CPU, no chunks yet) would leave Ollama computing.
 * Binding the signal into the client's `fetch` aborts the request itself, and
 * `client.abort()` is a second path. Per ask because `client.abort()` aborts
 * every request of that client.
 *
 * @param {{ signal: AbortSignal, baseFetch?: typeof fetch }} options
 */
export function createAskModel({ signal, baseFetch = fetch }) {
  const boundFetch = (url, init = {}) =>
    baseFetch(url, { ...init, signal: anySignal([init.signal, signal].filter(Boolean)) });
  const model = new ChatOllama({ model: MODEL, fetch: boundFetch });
  if (signal.aborted) model.client.abort();
  else signal.addEventListener("abort", () => model.client.abort(), { once: true });
  return model;
}
