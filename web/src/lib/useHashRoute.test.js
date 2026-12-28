// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { parseAskParams, parseRoute } from "./useHashRoute.js";

test("parseRoute knows the Lab and ignores everything after the first segment", () => {
  assert.equal(parseRoute("#/lab"), "lab");
  assert.equal(parseRoute("#/lab/answers/c01"), "lab");
  assert.equal(parseRoute("#/ask?file=a.js"), "ask");
  assert.equal(parseRoute("#/nope"), null);
});

test("parseAskParams: files is a flag only as a bare query key", () => {
  assert.deepEqual(parseAskParams("#/ask?files"), { files: true, file: null });
  assert.deepEqual(parseAskParams("#/ask"), { files: false, file: null });
  assert.equal(parseAskParams("#/ask?files=1").files, false);
  assert.equal(parseAskParams("#/ask?note=profiles").files, false);
  assert.equal(
    parseAskParams("#/ask?file=routes%2Ffiles.js").files,
    false,
    "a path containing 'files' is not the flag",
  );
  assert.equal(parseAskParams("#/ask/files").files, false);
});

test("parseAskParams: file is URL-decoded; empty, oversized or NUL-containing values are ignored", () => {
  assert.equal(parseAskParams("#/ask?file=routes%2Ffiles.js").file, "routes/files.js");
  assert.equal(parseAskParams("#/ask?file=a%20b.js&x=1").file, "a b.js");
  assert.equal(parseAskParams("#/ask?file=").file, null);
  assert.equal(parseAskParams(`#/ask?file=${"a".repeat(1001)}`).file, null);
  assert.equal(parseAskParams("#/ask?file=a%00b").file, null);
  assert.equal(parseAskParams(undefined).file, null);
});
