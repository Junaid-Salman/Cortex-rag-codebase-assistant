import { ApiError, apiFetch, errorFromResponse, isAbortError, networkError } from "./client.js";

/**
 * Parse a Server-Sent Events body. The server (`src/api/http.js · openSse`) writes `event: <name>\ndata: <json>\n\n`
 * plus `: ping` comments, but chunks can split anywhere (mid-line, mid-UTF-8 character), so this follows the general
 * SSE rules: lines end in \n, \r\n or \r, a blank line dispatches, multi-line data is joined with \n, one leading
 * space after the colon is dropped, unknown fields are ignored. An event cut off before its blank line is dropped.
 *
 * @param {Response} response a 2xx response with a body
 * @param {object} handlers
 * @param {(event: string, data: any) => void} handlers.onEvent `data` is parsed JSON; unparsable data arrives as
 *   `("parse-error", { event, raw })` and the stream continues
 * @param {() => void} [handlers.onActivity] called for every chunk of bytes (pings included): feeds a watchdog
 * @param {AbortSignal} [handlers.signal] aborting cancels the reader and rejects with an AbortError
 * @returns {Promise<void>} resolves when the server ends the stream
 */
export async function readSse(response, { onEvent, onActivity, signal }) {
  if (!response.body) throw new ApiError(response.status, "BAD_RESPONSE", "The API stream has no body.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const onAbort = () => reader.cancel().catch(() => {});
  if (signal?.aborted) onAbort();
  signal?.addEventListener("abort", onAbort, { once: true });

  let finished = false; // the server ended the stream normally
  let buffer = "";
  let eventName = "";
  let dataLines = [];

  const dispatch = () => {
    if (dataLines.length > 0) {
      const raw = dataLines.join("\n");
      const event = eventName || "message";
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        onEvent("parse-error", { event, raw });
        data = undefined;
      }
      if (data !== undefined) onEvent(event, data);
    }
    eventName = "";
    dataLines = [];
  };

  const handleLine = (line) => {
    if (line === "") return dispatch();
    if (line.startsWith(":")) return; // comment (heartbeat): activity was already reported for the chunk
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventName = value;
    else if (field === "data") dataLines.push(value);
    // `id`, `retry` and anything else: not used by this API.
  };

  /** Consume every complete line in the buffer. A trailing \r waits for the next chunk (it may be half a \r\n). */
  const drain = () => {
    let start = 0;
    for (let i = 0; i < buffer.length; i++) {
      const ch = buffer[i];
      if (ch !== "\n" && ch !== "\r") continue;
      if (ch === "\r" && i === buffer.length - 1) break;
      handleLine(buffer.slice(start, i));
      if (ch === "\r" && buffer[i + 1] === "\n") i++;
      start = i + 1;
    }
    buffer = buffer.slice(start);
  };

  try {
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (err) {
        if (signal?.aborted && !isAbortError(err)) throw new DOMException("Aborted", "AbortError");
        throw isAbortError(err) ? err : networkError(err);
      }
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (chunk.done) {
        buffer += decoder.decode(); // flush: a dangling partial character becomes U+FFFD in a frame we drop anyway
        // A \r held back as "maybe half a \r\n" is a real terminator now that no \n can follow.
        if (buffer.endsWith("\r")) {
          buffer += "\n";
          drain();
        }
        finished = true;
        break;
      }
      onActivity?.();
      // `stream: true` keeps a multi-byte character split across chunks intact.
      buffer += decoder.decode(chunk.value, { stream: true });
      drain();
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // Any abnormal exit (read error, abort, a handler that threw) must release the connection: an open reader
    // keeps the server generating while it holds the one-ask-at-a-time lock.
    if (!finished) reader.cancel().catch(() => {});
  }
}

/**
 * Inactivity timer for a stream: `touch()` on every sign of life (pass it as `onActivity`), `onTimeout` fires once if
 * `ms` pass without one. The server pings every 15 s, so 60 s of silence means the connection is dead.
 * @param {number} ms
 * @param {() => void} onTimeout
 * @returns {{ touch: () => void, stop: () => void }}
 */
export function withWatchdog(ms = 60000, onTimeout) {
  let timer = null;
  let stopped = false;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stopped = true;
      onTimeout();
    }, ms);
  };
  arm();
  return {
    touch() {
      if (!stopped) arm();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/** Open an SSE request. A non-2xx answer (409 BUSY, 404 ...) arrives as a JSON envelope before any event: throw it. */
async function openStream(path, { method, body, signal, onEvent, onActivity }) {
  const response = await apiFetch(path, { method, body, signal, headers: { Accept: "text/event-stream" } });
  if (!response.ok) throw await errorFromResponse(response);
  await readSse(response, { onEvent, onActivity, signal });
}

/**
 * POST a JSON body and read the SSE answer (`POST /ask`).
 * @param {string} path
 * @param {unknown} body
 * @param {{ signal?: AbortSignal, onEvent: (event: string, data: any) => void, onActivity?: () => void }} opts
 * @returns {Promise<void>} resolves when the stream ends; rejects with ApiError before the first event on a refusal
 */
export function postSse(path, body, opts) {
  return openStream(path, { ...opts, method: "POST", body });
}

/**
 * GET an SSE stream (`GET /index-jobs/:id/events`).
 * @param {string} path
 * @param {{ signal?: AbortSignal, onEvent: (event: string, data: any) => void, onActivity?: () => void }} opts
 */
export function getSse(path, opts) {
  return openStream(path, { ...opts, method: "GET" });
}
