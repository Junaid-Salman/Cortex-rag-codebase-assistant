import { ApiError, classifyError } from "./errors.js";

export { ApiError };

/**
 * The one error envelope for the whole API: `{ error: { code, message, hint, details? } }`.
 * Extra data (tag, askId, chunks, ...) goes in `details`, never at the top level.
 * The SSE `error` event carries the same inner object.
 *
 * @param {unknown} err
 * @param {{ phase?: string, secrets?: string[], log?: (...a: unknown[]) => void }} [opts]
 * @returns {{ status: number, body: { code: string, message: string, hint: string|null, details?: object } }}
 */
export function toErrorBody(err, opts = {}) {
  const { status, ...body } = classifyError(err, opts);
  return { status, body };
}

/** Write a JSON response. */
export function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(text);
}

/** Write an error as the standard envelope, classifying unknown errors. */
export function sendError(res, err, opts = {}) {
  const { status, body } = toErrorBody(err, opts);
  sendJson(res, status, { error: body }, opts.headers);
}

/**
 * Read a JSON request body.
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {{ limit?: number, allowEmpty?: boolean }} [opts]
 *   `allowEmpty`: an empty body (no Content-Type needed) yields `{}`.
 */
export async function readJson(req, { limit = 16 * 1024, allowEmpty = false } = {}) {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      tooLarge = true;
      continue; // drain without keeping it, so the response can still be written
    }
    chunks.push(chunk);
  }
  if (tooLarge) {
    throw new ApiError(413, "BODY_TOO_LARGE", `Request body is larger than ${limit} bytes.`, {
      details: { limit },
    });
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") {
    if (allowEmpty) return {};
    throw new ApiError(400, "BAD_JSON", "A JSON body is required.");
  }
  const type = String(req.headers["content-type"] ?? "").toLowerCase();
  if (!type.startsWith("application/json")) {
    throw new ApiError(415, "BAD_CONTENT_TYPE", "Content-Type must be application/json.", {
      hint: "Send the body as JSON with the header Content-Type: application/json.",
    });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "BAD_JSON", "The request body is not valid JSON.");
  }
}

/**
 * Start a Server-Sent Events response.
 *
 * Disconnect is detected from `res` (`close` while `!res.writableEnded`), NOT
 * from `req`: on Node 22 a POST `req` emits `close` as soon as its body has
 * been consumed, which would cancel every ask immediately.
 *
 * @param {import("node:http").ServerResponse} res
 * @param {{ heartbeatMs?: number, headers?: Record<string,string> }} [opts]
 */
export function openSse(res, { heartbeatMs = 15000, headers = {} } = {}) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    ...headers,
  });
  res.flushHeaders?.();

  let closed = false;
  const listeners = [];
  const timer = setInterval(() => comment("ping"), heartbeatMs);
  timer.unref?.();

  const stop = () => clearInterval(timer);
  res.on("close", () => {
    stop();
    if (!res.writableEnded && !closed) {
      closed = true;
      for (const fn of listeners) fn();
    }
  });

  function write(text) {
    if (closed || res.writableEnded || res.destroyed) return false;
    res.write(text);
    return true;
  }
  function comment(text) {
    return write(`: ${text}\n\n`);
  }
  return {
    /** Send one event; `data` is JSON-encoded. */
    send(event, data) {
      return write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    comment,
    /** End the stream. */
    close() {
      stop();
      if (!res.writableEnded) res.end();
    },
    /** Register a callback for an unexpected client disconnect. */
    onDisconnect(fn) {
      listeners.push(fn);
    },
  };
}
