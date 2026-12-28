/**
 * Every message the portal shows for an API failure, in one place. `docs/api.md` is the contract: the test in
 * `errorCopy.test.js` reads its error codes and fails when one has no entry here.
 *
 * `getCopy(code, context, error)` -> `{ tone, title, body, command?, checkHealth?, field?, kind? }`.
 * The same code can mean different things at different call sites (fact 15: `TAG_IN_USE` is "being indexed" from
 * `POST /repos` but "a question is being answered" from `POST /index-jobs`; `NOT_FOUND` is a file, a job or an
 * unknown endpoint), so an entry may override per context: "ask", "attach", "index", "file", "job". A code with no
 * entry, including `NOT_IMPLEMENTED` (501, not in the contract), falls back to the envelope's own `message` + `hint`.
 *
 * Client-only codes (no envelope ever arrived): `API_UNREACHABLE`, `BAD_RESPONSE`, `STREAM_ENDED`.
 */

const fromError = (e) => ({ title: e?.message || "Something went wrong", body: e?.hint || "" });
const generic = (title) => (e) => ({ title, body: e?.message || e?.hint || "" });

/** @type {Record<string, Record<string, (e: any) => object>>} */
const TABLE = {
  // --- malformed requests: things the UI normally prevents, so the wording is plain rather than helpful ---
  BAD_JSON: { default: generic("Cortex couldn't read that request") },
  BAD_REQUEST: { default: generic("Cortex couldn't use that request") },
  BAD_CONTENT_TYPE: { default: generic("Cortex couldn't read that request") },
  BODY_TOO_LARGE: { default: generic("That request is too large") },
  CONFIRM_MISMATCH: { default: generic("The confirmation didn't match") },
  METHOD_NOT_ALLOWED: { default: generic("Cortex doesn't accept that request") },
  BAD_TAG: {
    default: (e) => ({ title: "That isn't a valid index name", body: e.message || "" }),
    attach: (e) => ({ title: e.message, field: "tag" }),
  },
  BAD_NAME: {
    default: (e) => ({ title: "That name isn't allowed", body: e.message || "" }),
    index: (e) => ({ title: e.message, body: e.hint || "", field: "name" }),
  },
  BAD_REPO_PATH: {
    default: (e) => ({ title: "That folder can't be used", body: [e.message, e.hint].filter(Boolean).join(" ") }),
    attach: (e) => ({ title: e.message, body: e.hint || "", field: "folder" }),
    index: (e) => ({ title: e.message, body: e.hint || "", field: "folder" }),
  },
  BAD_PATH: {
    default: generic("Cortex can't open this path"),
    file: (e) => ({
      title: "Cortex can't open this path",
      body: e.hint || "It is outside the repo folder or isn't a source file the indexer reads.",
    }),
  },

  // --- lookups ---
  NOT_FOUND: {
    default: (e) => ({ title: "Not found", body: e.message || "" }),
    file: (e) => ({
      title: "This file no longer exists",
      body: e.hint || "It was in the index but isn't in the attached folder any more.",
    }),
    job: () => ({
      title: "That job is gone",
      body: "The API restarted, so its progress is gone. The repo's state below is current.",
    }),
    // The Lab's read-only eval routes: an unknown run or answer-set id, and a missing review.md (Q50).
    eval: () => ({
      title: "That eval data is gone",
      body: "The saved run or answer set isn't on this computer any more. Reload the data to see what is there.",
    }),
    review: () => ({
      title: "No review notes yet",
      body: "The manual review file hasn't been written on this computer.",
    }),
  },
  UNKNOWN_TAG: {
    default: () => ({ title: "That index no longer exists", body: "Pick another repo or index it again." }),
    attach: (e) => ({
      title: `No index called ${e.details?.tag ?? "that"} in Supabase.`,
      body: "Index the folder first, or check the tag.",
      field: "tag",
    }),
  },
  NO_REPO_ROOT: {
    default: () => ({
      title: "Attach the folder to see the code",
      body: "Answers still work. To open cited lines, tell Cortex where this repo lives on this computer.",
    }),
  },
  FILE_TOO_LARGE: {
    default: (e) => ({ title: "This file is too large to show", body: e.hint || "Cortex shows files up to 1 MB." }),
  },

  // --- security checks ---
  FORBIDDEN_HOST: {
    default: () => ({
      title: "The API rejects this page's address",
      body: "Add http://localhost:5173 to CORTEX_ALLOWED_ORIGINS and restart the API.",
    }),
  },
  FORBIDDEN_ORIGIN: {
    default: () => ({
      title: "The API rejects this page's address",
      body: "Add http://localhost:5173 to CORTEX_ALLOWED_ORIGINS and restart the API.",
    }),
  },

  // --- Ollama and Supabase ---
  OLLAMA_UNAVAILABLE: {
    default: () => ({
      title: "Ollama isn't running",
      body: "Cortex needs Ollama on this computer to read code and write answers. Start it, then try again:",
      command: "ollama serve",
      checkHealth: true,
    }),
  },
  MODEL_MISSING: {
    default: (e) => ({
      title: `Model ${e.details?.model ?? ""} isn't pulled`.replace("  ", " "),
      body: "Ollama is running but doesn't have this model yet. Pull it, then try again:",
      command: `ollama pull ${e.details?.model ?? "<model>"}`,
      checkHealth: true,
    }),
  },
  SUPABASE_TRANSIENT: {
    default: () => ({
      tone: "warning",
      title: "Supabase didn't answer — try again",
      body: "Cortex already retried a few times. This usually clears up in a few seconds.",
    }),
  },
  SUPABASE_UNAVAILABLE: {
    default: () => ({
      title: "Supabase didn't answer",
      body: "The free-tier project pauses after a week without use — wake it in the Supabase dashboard.",
    }),
  },
  INTERNAL: { default: (e) => ({ title: "Something broke inside Cortex", body: e.message || "" }) },

  // --- asking ---
  BUSY: {
    default: () => ({
      tone: "warning",
      title: "Another question is being answered",
      body: "Cortex answers one question at a time.",
    }),
  },
  CANCELLED: {
    default: () => ({
      tone: "warning",
      title: "You stopped this answer",
      body: "Cortex is ready for a new question. Ollama may stay busy for up to a minute while it finishes its current step.",
    }),
  },
  TAG_INDEXING: {
    default: () => ({
      tone: "warning",
      title: "This repo is being indexed",
      body: "You can ask once the index job finishes.",
    }),
  },
  STREAM_ENDED: {
    default: () => ({
      tone: "warning",
      title: "The connection closed early",
      body: "The answer stopped before it finished. Try again.",
    }),
  },

  // --- index jobs and attaching ---
  ORPHAN_JOB: {
    default: (e) => ({
      title: "An index process from an earlier run is still alive",
      body: `${e.details?.pid ? `It is PID ${e.details.pid}. ` : ""}Stop it and restart the API.`,
    }),
    index: (e) => ({
      title: `An index process from an earlier run is still alive${e.details?.pid ? ` (PID ${e.details.pid})` : ""}.`,
      body: "Stop it and restart the API.",
    }),
  },
  TAG_IN_USE: {
    // Same code, two meanings: no safe default, so say what the API said.
    default: fromError,
    attach: (e) => ({
      title: `${e.details?.tag ?? "That tag"} is being indexed. Attach the folder once the job finishes.`,
      field: "tag",
    }),
    index: (e) => ({
      title: `A question is being answered on ${e.details?.tag ?? "this tag"}.`,
      body: "Try again when it finishes.",
    }),
  },
  TAG_EXISTS: {
    default: (e) => ({ title: `An index named ${e.details?.tag ?? "that"} already exists.`, kind: "confirm" }),
  },
  ROOT_MISMATCH: {
    default: (e) => ({
      title: "That folder doesn't contain the files this index was built from.",
      body: e.hint || "",
      field: "folder",
      kind: "mismatch",
    }),
  },
  ALREADY_REGISTERED: {
    default: () => ({ title: "A folder is already registered for this tag.", kind: "confirm" }),
  },
  PROTECTED_TAG: {
    default: (e) => ({
      title: "The evaluation index can only be re-indexed from the CLI.",
      body: e.hint || "",
      field: "name",
    }),
  },
  JOB_RUNNING: {
    default: () => ({
      title: "Another index is running.",
      body: "Wait for it to finish, or cancel it.",
      kind: "running",
    }),
  },
  JOB_NOT_RUNNING: {
    default: () => ({ title: "That job already finished", body: "There is nothing left to cancel." }),
  },

  // --- client-only ---
  API_UNREACHABLE: {
    default: () => ({
      title: "Cortex's API isn't running",
      body: "Start it with `npm run api`.",
      command: "npm run api",
      checkHealth: true,
    }),
  },
  BAD_RESPONSE: {
    default: (e) => ({
      title: "Cortex got an answer it couldn't read",
      body: e.message || "The API replied with something unexpected.",
    }),
  },
};

/** True when the code has its own copy (as opposed to the envelope fallback). */
export const hasCopy = (code) => Object.hasOwn(TABLE, code);

/** Every code with its own copy. */
export const COPY_CODES = Object.keys(TABLE);

/**
 * @param {string | undefined} code
 * @param {"ask" | "attach" | "index" | "file" | "job" | "eval" | "review" | "default"} [context]
 * @param {{ message?: string, hint?: string | null, details?: object | null }} [error] the envelope's fields
 * @returns {{ tone: "danger" | "warning", title: string, body: string, command?: string, checkHealth?: boolean,
 *   field?: "tag" | "folder" | "name", kind?: "confirm" | "mismatch" | "running" }}
 */
export function getCopy(code, context = "default", error = {}) {
  const spec = hasCopy(code) ? TABLE[code] : null;
  const make = spec ? (spec[context] ?? spec.default) : fromError;
  const copy = { tone: "danger", body: "", ...make(error ?? {}) };
  if (!copy.title) copy.title = fromError(error).title; // an entry built from `message` when the envelope had none
  return copy;
}

// ---- call-site adapters (the components keep their previous shapes) --------------------------------------------

/** Copy for a failed ask (`POST /ask` refusal or SSE `error` event). */
export const describeAskError = (error) => getCopy(error?.code, "ask", error);

const asProblem = (copy) => ({
  field: copy.field ?? null,
  kind: copy.kind,
  message: copy.title,
  hint: copy.body || null,
});

/** `POST /repos` (attach an existing index to a folder). */
export const describeAttachError = (error) => asProblem(getCopy(error?.code, "attach", error));

/** `POST /index-jobs` (start an index job). */
export const describeIndexError = (error) => asProblem(getCopy(error?.code, "index", error));

const NAME_RULE = /^[a-z0-9][a-z0-9._-]{0,62}$/;

/**
 * Instant feedback for the index form. The API stays the authority (it also answers BAD_NAME / BAD_REPO_PATH).
 * @returns {{ folder?: string, name?: string }}
 */
export function validateIndexForm({ folder, name }) {
  const errors = {};
  const path = folder.trim();
  if (!path) errors.folder = "Enter the folder to index.";
  else if (!/^(\/|[A-Za-z]:[\\/])/.test(path)) errors.folder = "Use an absolute path, like /home/you/project.";
  if (!name) errors.name = "Give the index a name.";
  else if (name.endsWith("-naive")) errors.name = 'The name can\'t end in "-naive"; Cortex adds that to the baseline.';
  else if (!NAME_RULE.test(name))
    errors.name = "Use lowercase letters, numbers, dots and dashes, starting with a letter or number.";
  return errors;
}
