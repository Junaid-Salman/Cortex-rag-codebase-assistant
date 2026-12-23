/**
 * Retry an async function. Supabase occasionally rejects a request transiently
 * (e.g. PGRST303 "JWT issued at future" from server-side clock skew); retrying
 * beats losing a long run. Shared by `generateAnswers.js` and the API.
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @param {object} [opts]
 * @param {number} [opts.attempts=3] total tries, including the first
 * @param {number} [opts.delayMs=10000] wait between tries
 * @param {(err: Error) => boolean} [opts.shouldRetry] return false to rethrow at once
 * @param {(info: { attempt: number, err: Error, delayMs: number }) => void} [opts.onRetry] defaults to a stderr line
 * @param {(ms: number) => Promise<void>} [opts.sleep] injectable so tests need no real waits
 * @returns {Promise<T>}
 */
export async function withRetry(fn, opts = {}) {
  const {
    attempts = 3,
    delayMs = 10000,
    shouldRetry = () => true,
    onRetry = ({ attempt, err, delayMs: d }) =>
      console.error(`attempt ${attempt} failed (${err.message}); retrying in ${d / 1000}s`),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = opts;
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts || !shouldRetry(err)) throw err;
      onRetry({ attempt: i, err, delayMs });
      await sleep(delayMs);
    }
  }
}
