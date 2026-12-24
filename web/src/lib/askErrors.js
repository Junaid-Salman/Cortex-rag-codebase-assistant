/**
 * Copy for ask failures, keyed by error code with a fallback to the API's own message and hint (fact 15: codes are
 * not unique per meaning, so unknown ones are never guessed at). Step 9 widens this into the app-wide `errorCopy`.
 * @param {{ code: string, message?: string, hint?: string | null, details?: object | null }} error
 * @returns {{ tone: "danger" | "warning", title: string, body: string, command?: string, checkHealth?: boolean }}
 */
export function describeAskError(error) {
  const details = error?.details ?? {};
  switch (error?.code) {
    case "OLLAMA_UNAVAILABLE":
      return {
        tone: "danger",
        title: "Ollama isn't running",
        body: "Cortex needs Ollama on this computer to read code and write answers. Start it, then try again:",
        command: "ollama serve",
        checkHealth: true,
      };
    case "MODEL_MISSING":
      return {
        tone: "danger",
        title: `Model ${details.model ?? ""} isn't pulled`.replace("  ", " "),
        body: "Ollama is running but doesn't have this model yet. Pull it, then try again:",
        command: `ollama pull ${details.model ?? "<model>"}`,
        checkHealth: true,
      };
    case "SUPABASE_TRANSIENT":
      return {
        tone: "warning",
        title: "Supabase didn't answer — try again",
        body: "Cortex already retried a few times. This usually clears up in a few seconds.",
      };
    case "SUPABASE_UNAVAILABLE":
      return {
        tone: "danger",
        title: "Supabase didn't answer",
        body: "The free-tier project pauses after a week without use — wake it in the Supabase dashboard.",
      };
    case "TAG_INDEXING":
      return {
        tone: "warning",
        title: "This repo is being indexed",
        body: "You can ask once the index job finishes.",
      };
    case "ORPHAN_JOB":
      return {
        tone: "danger",
        title: "An index process from an earlier run is still alive",
        body: `${details.pid ? `It is PID ${details.pid}. ` : ""}Stop it and restart the API.`,
      };
    case "UNKNOWN_TAG":
      return { tone: "danger", title: "That index no longer exists", body: "Pick another repo or index it again." };
    case "FORBIDDEN_HOST":
    case "FORBIDDEN_ORIGIN":
      return {
        tone: "danger",
        title: "The API rejects this page's address",
        body: "Add http://localhost:5173 to CORTEX_ALLOWED_ORIGINS and restart the API.",
      };
    case "API_UNREACHABLE":
      return {
        tone: "danger",
        title: "Cortex's API isn't running",
        body: "Start it with `npm run api`.",
        checkHealth: true,
      };
    case "STREAM_ENDED":
      return {
        tone: "warning",
        title: "The connection closed early",
        body: "The answer stopped before it finished. Try again.",
      };
    default:
      return {
        tone: "danger",
        title: error?.message || "Something went wrong",
        body: error?.hint || "",
      };
  }
}
