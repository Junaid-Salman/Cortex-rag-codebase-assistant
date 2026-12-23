/**
 * Error classification for the API. The real errors are plain strings with no
 * host in them (`Error searching for documents: <code> <message> <details>` from
 * SupabaseVectorStore, `GraphRetriever: failed to fetch graph rows: <message>`
 * from the graph retriever, bare `fetch failed` from undici), so classification
 * uses the phase that threw plus message matching.
 */

/** An error that already carries its API status and code; classifyError passes it through. */
export class ApiError extends Error {
  /**
   * @param {number} status HTTP status
   * @param {string} code stable machine-readable code
   * @param {string} message
   * @param {{ hint?: string, details?: object }} [extra]
   */
  constructor(status, code, message, { hint, details } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.hint = hint ?? null;
    this.details = details;
  }
}

const TRANSIENT_RE = /PGRST303|JWT issued at future/i;
const SUPABASE_PREFIX_RE = /^(Error searching for documents:|GraphRetriever: failed to fetch graph rows:)/;
const NETWORK_RE = /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR|network|socket hang up/i;
const SERVER_ERROR_RE = /\b5\d\d\b|bad gateway|service unavailable|gateway time-?out/i;
const MODEL_MISSING_RE = /model\s+["']?([^"'\s]+)["']?\s+not found/i;

/** Message plus the nested `cause` chain (undici puts the real code on `cause`). */
function fullText(err) {
  const parts = [];
  for (let e = err, i = 0; e && i < 4; e = e.cause, i++) {
    parts.push(e.message ?? String(e), e.code ?? "");
  }
  return parts.filter(Boolean).join(" ");
}

/** True for the transient Supabase rejection (clock skew) that is worth retrying. */
export function isTransientSupabaseError(err) {
  return TRANSIENT_RE.test(fullText(err ?? ""));
}

/**
 * Remove anything that must never reach a client: configured secret values
 * (service key, Supabase URL), any URL, and JWT-shaped tokens.
 *
 * @param {string} text
 * @param {{ secrets?: Array<string|undefined|null> }} [opts]
 */
export function scrubSecrets(text, { secrets = [] } = {}) {
  let out = String(text ?? "");
  // Longest first so a secret that contains another is removed whole; skip
  // very short values that would mangle ordinary text.
  const list = secrets.filter((s) => typeof s === "string" && s.length >= 4).sort((a, b) => b.length - a.length);
  for (const s of list) out = out.split(s).join("[redacted]");
  out = out.replace(/https?:\/\/[^\s"'<>)]+/gi, "[url]");
  out = out.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[redacted]");
  return out;
}

/**
 * Map a thrown error to `{ status, code, message, hint, details? }`.
 *
 * @param {unknown} err
 * @param {{ phase?: "embed"|"supabase"|"generate"|"retrieve"|"fs", secrets?: string[], log?: (...a: unknown[]) => void }} [opts]
 *   `retrieve` = vector + graph run together; the message decides which side failed.
 */
export function classifyError(err, { phase, secrets = [], log = console.error } = {}) {
  const clean = (t) => scrubSecrets(t, { secrets });
  const make = (status, code, message, hint, details) => {
    const out = { status, code, message: clean(message), hint: hint ?? null };
    if (details) out.details = details;
    return out;
  };

  if (err instanceof ApiError) return make(err.status, err.code, err.message, err.hint, err.details);

  const text = fullText(err);
  const message = err?.message ?? String(err);

  if (TRANSIENT_RE.test(text)) {
    return make(503, "SUPABASE_TRANSIENT", "Supabase rejected the request temporarily.", "Retry in a few seconds.");
  }

  const missing = MODEL_MISSING_RE.exec(message);
  if (missing && phase !== "supabase" && phase !== "fs") {
    return make(
      503,
      "MODEL_MISSING",
      `Ollama model ${missing[1]} is not installed.`,
      `Run: ollama pull ${missing[1]}`,
      {
        model: missing[1],
      },
    );
  }

  // A Supabase-thrown message wins over the caller's phase (retrieval runs both).
  const supabase = phase === "supabase" || SUPABASE_PREFIX_RE.test(message);
  if (supabase) {
    if (NETWORK_RE.test(text) || SERVER_ERROR_RE.test(text)) {
      return make(
        503,
        "SUPABASE_UNAVAILABLE",
        "Supabase is not reachable.",
        "The free-tier project pauses after a week idle; wake it in the Supabase dashboard, then retry.",
      );
    }
  } else if (phase === "embed" || phase === "generate" || phase === "retrieve") {
    if (NETWORK_RE.test(text)) {
      return make(503, "OLLAMA_UNAVAILABLE", "Ollama is not reachable.", "Start it with `ollama serve`, then retry.");
    }
  }

  // Unknown: log the original server-side, return nothing specific.
  log(`[api] unclassified error (phase ${phase ?? "unknown"}):`, err);
  return make(500, "INTERNAL", "Internal error.", "Check the server log.");
}
