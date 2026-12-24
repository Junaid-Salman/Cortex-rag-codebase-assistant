/**
 * JSON client for the Cortex API (docs/api.md). Browser code only talks to `/api/v1` through the dev/preview proxy;
 * nothing here knows about Supabase or Ollama.
 *
 * Client-only error codes (no envelope ever reached us; `status` is the HTTP status or 0):
 * - `API_UNREACHABLE`: `fetch` rejected, or a proxy answered 502/503/504 without an API envelope.
 * - `BAD_RESPONSE`: the body was empty, not JSON, or not the documented shape.
 */

export const API_BASE = "/api/v1";

/** An API error envelope (`{ error: { code, message, hint, details? } }`) as a throwable. */
export class ApiError extends Error {
  /**
   * @param {number} status HTTP status, or 0 for failures that never produced a response
   * @param {string} code
   * @param {string} message
   * @param {{ hint?: string | null, details?: object | null }} [extra]
   */
  constructor(status, code, message, { hint = null, details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.hint = hint;
    this.details = details;
  }
}

/** True for the error `fetch` and stream readers raise when an AbortSignal fires; callers treat it as "stopped". */
export function isAbortError(err) {
  return Boolean(err) && err.name === "AbortError";
}

/**
 * Build an ApiError from the inner envelope object, as found in a response body or an SSE `error` event.
 * Returns null when `inner` is not shaped like an envelope.
 */
export function apiErrorFromEnvelope(status, inner) {
  if (!inner || typeof inner !== "object" || typeof inner.code !== "string") return null;
  return new ApiError(status, inner.code, typeof inner.message === "string" ? inner.message : inner.code, {
    hint: typeof inner.hint === "string" ? inner.hint : null,
    details: inner.details && typeof inner.details === "object" ? inner.details : null,
  });
}

/** Wrap a rejected `fetch` (server down, connection refused); an abort is passed through untouched. */
export function networkError(err) {
  if (isAbortError(err)) return err;
  return new ApiError(0, "API_UNREACHABLE", "Cortex's API isn't reachable.", {
    hint: "Start it with `npm run api`.",
  });
}

/** Turn a non-2xx response into an ApiError: envelope if there is one, else a client-only code. */
export async function errorFromResponse(response) {
  let body = null;
  try {
    body = JSON.parse(await response.text());
  } catch {
    // Empty or non-JSON body (e.g. an HTML page from the proxy): handled below.
  }
  const fromEnvelope = apiErrorFromEnvelope(response.status, body?.error);
  if (fromEnvelope) return fromEnvelope;
  if ([502, 503, 504].includes(response.status)) {
    return new ApiError(response.status, "API_UNREACHABLE", "Cortex's API isn't reachable.", {
      hint: "Start it with `npm run api`.",
    });
  }
  return new ApiError(response.status, "BAD_RESPONSE", `Unexpected response from the API (HTTP ${response.status}).`);
}

/**
 * `fetch` wrapper shared with the SSE helpers: sets the JSON content type only when there is a body (the API refuses
 * other POST content types, and a header on a GET would force a preflight), and maps a failed `fetch` to ApiError.
 * @param {string} path path under `/api/v1`, starting with `/`
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string> }} [opts]
 * @returns {Promise<Response>} the raw response (not yet checked for `ok`)
 */
export async function apiFetch(path, { method = "GET", body, signal, headers = {} } = {}) {
  const init = { method, signal, headers: { ...headers } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  try {
    return await fetch(`${API_BASE}${path}`, init);
  } catch (err) {
    throw networkError(err);
  }
}

/**
 * One JSON request. Resolves with the parsed body; rejects with ApiError (or an AbortError, untouched).
 * @param {string} path
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal }} [opts]
 */
export async function requestJson(path, opts = {}) {
  const response = await apiFetch(path, { ...opts, headers: { Accept: "application/json" } });
  if (!response.ok) throw await errorFromResponse(response);
  let text;
  try {
    text = await response.text();
  } catch (err) {
    throw networkError(err);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(response.status, "BAD_RESPONSE", "The API answered with something that is not JSON.");
  }
}
