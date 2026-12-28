/** Small display formatters shared by the top bar and the repo cards. */

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "16 Oct" (with the year when it is not the current one); "" for a missing or invalid ISO string. */
export function formatDate(iso, now = new Date()) {
  if (typeof iso !== "string") return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return (date.getFullYear() === now.getFullYear() ? DAY_MONTH : DAY_MONTH_YEAR).format(date);
}

const count = (n, one, many) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The top bar's meta line: "50 chunks · 407 graph rows · indexed 16 Oct". Parts without data (counts that could not
 * be read, tags attached rather than indexed here) are left out.
 * @param {{ chunks?: number | null, graphRows?: number | null, indexedAt?: string | null }} repo
 */
export function repoMeta(repo, now = new Date()) {
  const parts = [];
  if (Number.isFinite(repo?.chunks)) parts.push(count(repo.chunks, "chunk", "chunks"));
  if (Number.isFinite(repo?.graphRows)) parts.push(count(repo.graphRows, "graph row", "graph rows"));
  const date = formatDate(repo?.indexedAt, now);
  if (date) parts.push(`indexed ${date}`);
  return parts.join(" · ");
}

/** Replace a leading /home/<user>/ or /Users/<user>/ with ~/ (display only; the API returns absolute paths). */
export function shortenPath(path) {
  return typeof path === "string" ? path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~") : "";
}

/** "14 s", "2 min 14 s" from milliseconds (floored; negative or invalid is 0). */
export function formatElapsed(ms) {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

/** "0:04", "12:09": the compact timer shown while Cortex is still searching. */
export function formatClock(ms) {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "answered in 8 min 29 s" duration from the API's `seconds`. */
export const formatSeconds = (seconds) => formatElapsed(Number(seconds) * 1000);

/** "less than a minute ago", "2 min ago", "3 h ago" from an ISO time; "" when unknown. */
export function formatAgo(iso, now = Date.now()) {
  const then = typeof iso === "string" ? Date.parse(iso) : NaN;
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60000);
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}
