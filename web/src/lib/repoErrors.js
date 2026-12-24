/**
 * Copy for the Repos screen's refusals, per call site: the same API code can mean different things (fact 15).
 * `TAG_IN_USE` from `POST /repos` means "being indexed"; from `POST /index-jobs` it means "a question is being
 * answered". Unlisted codes fall back to the API's own message and hint. Step 9 folds this into `errorCopy`.
 * @returns {{ field: "tag" | "folder" | "name" | null, message: string, hint?: string | null, kind?: string }}
 */
function fallback(err) {
  return { field: null, message: err?.message || "Something went wrong.", hint: err?.hint ?? null };
}

/** `POST /repos` (attach an existing index to a folder). */
export function describeAttachError(err) {
  const tag = err?.details?.tag;
  switch (err?.code) {
    case "TAG_IN_USE":
      return {
        field: "tag",
        message: `${tag ?? "That tag"} is being indexed. Attach the folder once the job finishes.`,
      };
    case "UNKNOWN_TAG":
      return {
        field: "tag",
        message: `No index called ${tag ?? "that"} in Supabase.`,
        hint: "Index the folder first, or check the tag.",
      };
    case "ROOT_MISMATCH":
      return {
        field: "folder",
        kind: "mismatch",
        message: "That folder doesn't contain the files this index was built from.",
        hint: err.hint ?? null,
      };
    case "ALREADY_REGISTERED":
      return { field: null, kind: "confirm", message: "A folder is already registered for this tag." };
    case "BAD_TAG":
      return { field: "tag", message: err.message };
    case "BAD_REPO_PATH":
      return { field: "folder", message: err.message, hint: err.hint ?? null };
    default:
      return fallback(err);
  }
}

/** `POST /index-jobs` (start an index job). */
export function describeIndexError(err) {
  const d = err?.details ?? {};
  switch (err?.code) {
    case "TAG_EXISTS":
      return { field: null, kind: "confirm", message: `An index named ${d.tag} already exists.` };
    case "PROTECTED_TAG":
      return {
        field: "name",
        message: "The evaluation index can only be re-indexed from the CLI.",
        hint: err.hint ?? null,
      };
    case "JOB_RUNNING":
      return {
        field: null,
        kind: "running",
        message: "Another index is running.",
        hint: "Wait for it to finish, or cancel it.",
      };
    case "TAG_IN_USE":
      return {
        field: null,
        message: `A question is being answered on ${d.tag ?? "this tag"}.`,
        hint: "Try again when it finishes.",
      };
    case "ORPHAN_JOB":
      return {
        field: null,
        message: `An index process from an earlier run is still alive${d.pid ? ` (PID ${d.pid})` : ""}.`,
        hint: "Stop it and restart the API.",
      };
    case "BAD_NAME":
      return { field: "name", message: err.message, hint: err.hint ?? null };
    case "BAD_REPO_PATH":
      return { field: "folder", message: err.message, hint: err.hint ?? null };
    default:
      return fallback(err);
  }
}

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
