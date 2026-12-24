/**
 * "Also build a text-split baseline" intents (Q29, W5, PR3). The text-split twin starts when the AST job ends
 * successfully; the intent lives in `localStorage` so a page reload in between does not lose it, and `twinStarted`
 * is saved BEFORE the twin is requested so a second `end` event or a second page load can never start it twice.
 *
 * Intent: { astJobId, name, repoPath, twinStarted }
 */

const KEY = "cortex.twinIntents";
const MAX = 20;

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** @returns {{ astJobId: string, name: string, repoPath: string, twinStarted: boolean }[]} */
export function loadIntents(storage = defaultStorage()) {
  try {
    const parsed = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((i) => i && typeof i.astJobId === "string") : [];
  } catch {
    return [];
  }
}

function save(intents, storage) {
  try {
    storage?.setItem(KEY, JSON.stringify(intents.slice(-MAX)));
  } catch {
    // Without storage the twin still starts on `end`; only the reload safety net is lost.
  }
}

/** Remember that the AST job `astJobId` should be followed by a text-split job for `name`. */
export function addIntent({ astJobId, name, repoPath }, storage = defaultStorage()) {
  const rest = loadIntents(storage).filter((i) => i.astJobId !== astJobId);
  save([...rest, { astJobId, name, repoPath, twinStarted: false }], storage);
}

/**
 * Claim the right to start the twin for `astJobId`. Returns the intent exactly once: the first caller gets it (and
 * `twinStarted` is persisted as true before it returns); every later caller gets null.
 */
export function claimIntent(astJobId, storage = defaultStorage()) {
  const intents = loadIntents(storage);
  const intent = intents.find((i) => i.astJobId === astJobId);
  if (!intent || intent.twinStarted) return null;
  save(
    intents.map((i) => (i.astJobId === astJobId ? { ...i, twinStarted: true } : i)),
    storage,
  );
  return intent;
}

/** Forget an intent (the AST job failed, was cancelled, or is gone after an API restart). */
export function dropIntent(astJobId, storage = defaultStorage()) {
  save(
    loadIntents(storage).filter((i) => i.astJobId !== astJobId),
    storage,
  );
}
