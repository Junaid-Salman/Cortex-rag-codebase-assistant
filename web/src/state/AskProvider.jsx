import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { askStatus, cancelAsk, startAsk } from "../api/endpoints.js";
import { isAbortError } from "../api/client.js";
import { withWatchdog } from "../api/sse.js";
import { appendExchange, clearHistory as clearStoredHistory, loadHistory, rememberAsk } from "../lib/history.js";
import { MAX_QUESTION } from "../lib/limits.js";
import { AskContext } from "./askContext.js";
import { LEAVE_WARNING_STATUSES, askReducer, initialAskState, isActive } from "./askMachine.js";

const WATCHDOG_MS = 60000; // the server pings every 15 s; a minute of silence means the connection is dead
const CANCEL_GRACE_MS = 5000; // after POST /ask/cancel, wait this long for the CANCELLED event, then abort the fetch
const FINISHING_WINDOW_MS = 30000; // a BUSY this soon after our own pre-retrieval Stop is "finishing", not a failure
const POLL_MS = 5000; // "Wait for it" polls GET /ask/status this often

/** The `otherAsk` banner data from a `GET /ask/status` answer: busy and not our own ask. */
const otherFrom = (status, ourAskId) =>
  status.busy && status.askId !== ourAskId
    ? { askId: status.askId, tag: status.tag, startedAt: status.startedAt }
    : null;

/**
 * Owns the ask stream. It is mounted above the router so leaving the Ask screen never closes the connection (closing
 * it would cancel a minutes-long answer on the server). Everything the screens need comes through `useAsk()`.
 * @param {{ children: import("react").ReactNode }} props
 */
export default function AskProvider({ children }) {
  const [state, dispatch] = useReducer(askReducer, initialAskState);
  const [otherAsk, setOtherAsk] = useState(null); // { askId, tag, startedAt } held by someone else
  const [queued, setQueued] = useState(null); // question waiting for the other ask to finish
  const [histories, setHistories] = useState({}); // tag -> exchanges saved or loaded this session

  // Mutable run bookkeeping read by callbacks only (never during render).
  const runRef = useRef(null);
  const lastStopRef = useRef(null); // { at, tag }: our own Stop before `retrieval` (the API keeps the lock a few seconds)
  const queueRef = useRef(null);
  const mountedRef = useRef(true);

  const answering = LEAVE_WARNING_STATUSES.includes(state.status);
  const isAnswering = isActive(state);

  // Warn before a reload or tab close while an answer is being produced: leaving cancels it. Browsers ignore custom
  // text, so the handler only asks for the generic prompt.
  useEffect(() => {
    if (!answering) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [answering]);

  const checkStatus = useCallback(async () => {
    try {
      const status = await askStatus();
      const ours = runRef.current?.askId;
      if (!mountedRef.current) return status;
      setOtherAsk(
        status.busy && status.askId !== ours
          ? { askId: status.askId, tag: status.tag, startedAt: status.startedAt }
          : null,
      );
      return status;
    } catch {
      return null; // the health pill reports an unreachable API; a failed probe just leaves the banner as it was
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    // Page load: is another tab already answering? (State is set in the promise callback, not synchronously.)
    askStatus()
      .then((status) => {
        if (mountedRef.current) setOtherAsk(otherFrom(status, runRef.current?.askId));
      })
      .catch(() => {});
    return () => {
      mountedRef.current = false;
      const run = runRef.current;
      if (run) {
        run.ended = true; // no dispatches after unmount
        run.controller.abort();
      }
      if (queueRef.current) clearTimeout(queueRef.current.timer);
    };
  }, []);

  // While a "busy elsewhere" notice is up and we are not answering, look again every few seconds so the lock lifts
  // when the other ask ends (another tab, or our own just-stopped ask finishing on the server).
  const blockedByOther = otherAsk !== null && !isAnswering;
  useEffect(() => {
    if (!blockedByOther) return undefined;
    const timer = setInterval(() => void checkStatus(), POLL_MS);
    return () => clearInterval(timer);
  }, [blockedByOther, checkStatus]);

  const cancelWait = useCallback(() => {
    if (queueRef.current) clearTimeout(queueRef.current.timer);
    queueRef.current = null;
    setQueued(null);
  }, []);

  /**
   * Ask a question. Ignored while another answer of ours is in flight.
   * @param {{ tag: string, question: string, promptVersion?: "cited" | "legacy" }} request
   */
  const ask = useCallback(
    async ({ tag, question, promptVersion = "cited" }) => {
      const text = typeof question === "string" ? question.trim() : "";
      if (typeof tag !== "string" || !tag || text.length === 0 || text.length > MAX_QUESTION) return;
      if (runRef.current) return;
      cancelWait();

      const controller = new AbortController();
      const run = {
        controller,
        tag,
        question: text,
        promptVersion,
        askId: null,
        sources: [],
        warnings: [],
        tokens: "",
        ended: false,
        stopping: false,
        stopTimer: null,
        startedAt: Date.now(),
      };
      runRef.current = run;
      dispatch({ type: "submit", tag, question: text, promptVersion, now: run.startedAt });

      const watchdog = withWatchdog(WATCHDOG_MS, () => {
        if (run.ended) return;
        run.ended = true;
        dispatch({ type: "watchdog" });
        controller.abort();
      });

      const finish = (action) => {
        if (run.ended) return;
        run.ended = true;
        dispatch(action);
      };

      const onEvent = (event, data) => {
        if (run.ended) return;
        if (event === "retrieval") {
          run.askId = data.askId ?? null;
          if (run.askId) rememberAsk(run.askId, text);
          setOtherAsk(null); // our own ask holds the lock now; nothing else is blocking
          run.sources = Array.isArray(data.sources) ? data.sources : [];
          run.warnings = Array.isArray(data.warnings) ? data.warnings : [];
          dispatch({ type: "retrieval", data });
        } else if (event === "token") {
          if (typeof data.text !== "string") return;
          run.tokens += data.text;
          dispatch({ type: "token", text: data.text });
        } else if (event === "done") {
          const answer = typeof data.answer === "string" ? data.answer : run.tokens;
          const { list } = appendExchange(tag, {
            at: Date.now(),
            question: text,
            promptVersion,
            answer,
            seconds: typeof data.seconds === "number" ? data.seconds : null,
            sources: run.sources,
            warnings: run.warnings,
            citationCheck: data.citationCheck ?? null,
            reason: data.reason ?? null,
          });
          setHistories((prev) => ({ ...prev, [tag]: list }));
          finish({ type: "done", data });
        } else if (event === "error") {
          finish({ type: "sse-error", error: data });
        }
        // "parse-error" and unknown events: ignored, the stream continues.
      };

      try {
        await startAsk(
          { tag, question: text, promptVersion },
          { signal: controller.signal, onEvent, onActivity: watchdog.touch },
        );
        // The server closed the stream without `done` or `error`.
        finish({
          type: "sse-error",
          error: { code: "STREAM_ENDED", message: "The connection closed before the answer finished.", hint: null },
        });
      } catch (err) {
        if (isAbortError(err)) {
          // Our own abort: a Stop (watchdog and unmount already marked the run ended).
          finish({
            type: "sse-error",
            error: { code: "CANCELLED", message: "You stopped this answer.", hint: null },
          });
        } else {
          const finishing =
            err?.code === "BUSY" &&
            lastStopRef.current !== null &&
            Date.now() - lastStopRef.current.at <= FINISHING_WINDOW_MS &&
            lastStopRef.current.tag === (err.details?.tag ?? tag);
          if (err?.code === "BUSY" && mountedRef.current) {
            setOtherAsk({
              askId: err.details?.askId ?? null,
              tag: err.details?.tag ?? tag,
              startedAt: err.details?.startedAt ?? null,
            });
          }
          finish({ type: "http-error", error: err, finishing });
        }
      } finally {
        watchdog.stop();
        clearTimeout(run.stopTimer);
        if (runRef.current === run) runRef.current = null;
      }
    },
    [cancelWait],
  );

  /**
   * Stop the running answer. With an `askId` the server is asked to cancel exactly that ask, and if no `CANCELLED`
   * arrives within 5 s the fetch is aborted (closing the connection cancels too). Before `retrieval` there is no id:
   * abort only. A bare `POST /ask/cancel {}` could stop another tab's ask.
   */
  const stop = useCallback(async () => {
    const run = runRef.current;
    if (!run || run.ended || run.stopping) return;
    run.stopping = true;
    dispatch({ type: "cancel-requested" });
    if (run.askId) {
      run.stopTimer = setTimeout(() => run.controller.abort(), CANCEL_GRACE_MS);
      try {
        await cancelAsk(run.askId);
      } catch {
        run.controller.abort(); // could not reach the API: closing the connection is the fallback
      }
    } else {
      lastStopRef.current = { at: Date.now(), tag: run.tag };
      run.controller.abort();
    }
  }, []);

  /** Back to idle (dismiss an error or stopped card). Ignored while answering. */
  const reset = useCallback(() => dispatch({ type: "reset" }), []);

  /** Stop someone else's ask by id (the busy card's "Stop that one"), then refresh the status. */
  const stopOther = useCallback(
    async (askId) => {
      if (typeof askId !== "string" || !askId) return;
      try {
        await cancelAsk(askId);
      } finally {
        await checkStatus();
      }
    },
    [checkStatus],
  );

  /** "Wait for it": poll the ask status every 5 s and send `request` once idle. Cancel with `cancelWait()`. */
  const waitForIdle = useCallback(
    (request) => {
      cancelWait();
      const item = { request, timer: null };
      queueRef.current = item;
      setQueued(request);
      const poll = async () => {
        const status = await checkStatus();
        if (queueRef.current !== item) return; // cancelled while the probe was in flight
        if (status && !status.busy) {
          queueRef.current = null;
          setQueued(null);
          void ask(request);
        } else {
          item.timer = setTimeout(poll, POLL_MS);
        }
      };
      item.timer = setTimeout(poll, POLL_MS);
    },
    [ask, cancelWait, checkStatus],
  );

  /** Completed exchanges for a tag, oldest first (kept in `localStorage`, last 20). */
  const historyFor = (tag) => histories[tag] ?? loadHistory(tag);

  const clearHistory = useCallback((tag) => {
    clearStoredHistory(tag);
    setHistories((prev) => ({ ...prev, [tag]: [] }));
  }, []);

  const value = {
    state,
    isAnswering, // PR1: the repo switcher and the repo cards' Ask/Files actions lock on this
    otherAsk,
    queued,
    ask,
    stop,
    reset,
    stopOther,
    checkStatus,
    waitForIdle,
    cancelWait,
    historyFor,
    clearHistory,
  };
  return <AskContext.Provider value={value}>{children}</AskContext.Provider>;
}
