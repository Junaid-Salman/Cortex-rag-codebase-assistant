/**
 * Pure state machine for one question/answer. No React, no network: the provider feeds it events from the stream.
 *
 * Statuses: idle -> retrieving (POST sent, no `retrieval` yet) -> waiting (sources known, no token yet) -> streaming
 * -> done, plus cancelling (Stop pressed), cancelled, error, busy (409 BUSY before any stream) and lost (watchdog).
 *
 * Client-only error code `STREAM_ENDED`: the server closed the stream without `done` or `error`.
 */

/** Statuses in which a request is in flight (a new `submit` is ignored). `cancelling` still holds the connection. */
export const ACTIVE_STATUSES = ["retrieving", "waiting", "streaming", "cancelling"];

/** Statuses that warn before leaving the page: the answer is being produced and leaving cancels it. */
export const LEAVE_WARNING_STATUSES = ["retrieving", "waiting", "streaming"];

export const initialAskState = Object.freeze({
  status: "idle",
  tag: null,
  question: "",
  promptVersion: "cited",
  askId: null,
  sources: [],
  warnings: [],
  answer: "",
  seconds: null,
  citationCheck: null,
  reason: null,
  error: null, // { code, message, hint, details, status? }
  finishing: false, // busy only: the lock is most likely our own just-stopped ask (fact 16)
  startedAt: null, // client clock (ms), for the elapsed timer
});

/** @param {{ status: string }} state */
export const isActive = (state) => ACTIVE_STATUSES.includes(state.status);

/** Normalise an ApiError or an SSE `error` payload into the plain object kept in state. */
export function toErrorInfo(err) {
  return {
    code: err?.code ?? "INTERNAL",
    message: err?.message ?? "Something went wrong.",
    hint: err?.hint ?? null,
    details: err?.details ?? null,
    status: err?.status ?? null,
  };
}

/**
 * @param {typeof initialAskState} state
 * @param {{ type: string } & Record<string, any>} action
 *   submit `{ tag, question, promptVersion?, now }`, retrieval `{ data }`, token `{ text }`, done `{ data }`,
 *   sse-error `{ error }`, http-error `{ error, finishing? }`, cancel-requested, watchdog, reset
 */
export function askReducer(state, action) {
  switch (action.type) {
    case "submit":
      if (isActive(state)) return state;
      return {
        ...initialAskState,
        status: "retrieving",
        tag: action.tag,
        question: action.question,
        promptVersion: action.promptVersion ?? "cited",
        startedAt: action.now,
      };

    case "retrieval":
      if (state.status !== "retrieving") return state;
      return {
        ...state,
        status: "waiting",
        askId: action.data.askId ?? null,
        sources: Array.isArray(action.data.sources) ? action.data.sources : [],
        warnings: Array.isArray(action.data.warnings) ? action.data.warnings : [],
      };

    case "token":
      // A token before `retrieval` should never happen; ignore it rather than show an answer with no sources.
      if (state.status === "waiting" || state.status === "streaming") {
        return { ...state, status: "streaming", answer: state.answer + action.text };
      }
      if (state.status === "cancelling") return { ...state, answer: state.answer + action.text };
      return state;

    case "done":
      if (!["waiting", "streaming", "cancelling"].includes(state.status)) return state;
      return {
        ...state,
        status: "done",
        // The server's answer is authoritative; fall back to what the tokens built if it is missing.
        answer: typeof action.data.answer === "string" ? action.data.answer : state.answer,
        seconds: typeof action.data.seconds === "number" ? action.data.seconds : null,
        citationCheck: action.data.citationCheck ?? null,
        reason: action.data.reason ?? null,
      };

    case "sse-error":
      if (!isActive(state)) return state;
      return {
        ...state,
        status: action.error?.code === "CANCELLED" ? "cancelled" : "error",
        error: toErrorInfo(action.error),
      };

    case "http-error": {
      // A failure that is not a stream event: a 4xx/5xx before the stream opened (`BUSY` and friends), or the
      // connection dying mid-answer (`API_UNREACHABLE`). Accepted in every active status so the card never sticks.
      if (!isActive(state)) return state;
      // BUSY is a refusal of a question that never started: only before `retrieval` (no askId yet).
      const refused = action.error?.code === "BUSY" && state.askId === null;
      return {
        ...state,
        status: refused ? "busy" : "error",
        error: toErrorInfo(action.error),
        finishing: refused && Boolean(action.finishing),
      };
    }

    case "cancel-requested":
      if (!["retrieving", "waiting", "streaming"].includes(state.status)) return state;
      return { ...state, status: "cancelling" };

    case "watchdog":
      if (!isActive(state)) return state;
      return { ...state, status: "lost" };

    case "reset":
      // Never drop a running answer; the caller stops it first.
      return isActive(state) ? state : initialAskState;

    default:
      return state;
  }
}
