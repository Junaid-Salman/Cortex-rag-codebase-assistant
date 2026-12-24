// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { formatAgo, formatClock, formatElapsed, formatSeconds, formatDate, repoMeta, shortenPath } from "./format.js";

const now = new Date("2026-12-25T12:00:00Z");

test("formatDate gives day and month, adds the year for other years, and is empty for junk", () => {
  assert.match(formatDate("2026-10-16T10:00:00.000Z", now), /^16 Oct$/);
  assert.match(formatDate("2025-10-16T10:00:00.000Z", now), /^16 Oct 2025$/);
  assert.equal(formatDate(null, now), "");
  assert.equal(formatDate("not a date", now), "");
});

test("repoMeta joins what is known and leaves out the rest", () => {
  assert.equal(
    repoMeta({ chunks: 50, graphRows: 407, indexedAt: "2026-10-16T10:00:00.000Z" }, now),
    "50 chunks · 407 graph rows · indexed 16 Oct",
  );
  assert.equal(repoMeta({ chunks: 1, graphRows: 0, indexedAt: null }, now), "1 chunk · 0 graph rows");
  assert.equal(repoMeta({ chunks: null, graphRows: null, indexedAt: null }, now), "");
  assert.equal(repoMeta({ chunks: 1284, graphRows: 9630 }, now), "1,284 chunks · 9,630 graph rows");
});

test("shortenPath shortens a home directory prefix only", () => {
  assert.equal(shortenPath("/home/ann/work/api"), "~/work/api");
  assert.equal(shortenPath("/Users/ann/work"), "~/work");
  assert.equal(shortenPath("/srv/code"), "/srv/code");
  assert.equal(shortenPath(undefined), "");
});

test("elapsed formats: seconds, minutes, clock, and bad input", () => {
  assert.equal(formatElapsed(14000), "14 s");
  assert.equal(formatElapsed(134000), "2 min 14 s");
  assert.equal(formatElapsed(-5), "0 s");
  assert.equal(formatElapsed(NaN), "0 s");
  assert.equal(formatClock(4000), "0:04");
  assert.equal(formatClock(729000), "12:09");
  assert.equal(formatSeconds(509), "8 min 29 s");
});

test("formatAgo gives minutes and hours and tolerates junk", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  assert.equal(formatAgo("2026-12-25T11:59:40Z", now), "less than a minute ago");
  assert.equal(formatAgo("2026-12-25T11:57:30Z", now), "2 min ago");
  assert.equal(formatAgo("2026-12-25T09:00:00Z", now), "3 h ago");
  assert.equal(formatAgo(undefined, now), "");
  assert.equal(formatAgo("nope", now), "");
});
