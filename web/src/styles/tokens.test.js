// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contrastRatio } from "../lib/contrast.js";

const css = fs.readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

/** `--name: #hex;` pairs inside the block that starts at `selector`. */
function colours(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `no ${selector} block`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{3,8});/gi)].map((m) => [m[1], m[2]]));
}

const THEMES = { light: colours(":root"), dark: colours('[data-theme="dark"]') };

const TOKEN_NAMES = [
  "bg", "surface", "surface-2", "border", "text", "text-muted", "primary", "primary-text", "on-primary", "accent",
  "accent-soft", "accent-text", "cited-line", "success", "success-soft", "warning", "warning-soft", "danger",
  "danger-soft", "on-danger", "code-text", "line-num",
]; // prettier-ignore

// [foreground, background, minimum ratio]: 4.5 for text, 3 for UI shapes such as the focus ring.
const PAIRS = [
  ["text", "bg", 4.5],
  ["text", "surface", 4.5],
  ["text-muted", "surface", 4.5],
  ["primary-text", "surface", 4.5],
  ["on-primary", "primary", 4.5],
  ["on-danger", "danger", 4.5],
  ["accent-text", "accent-soft", 4.5],
  ["line-num", "surface", 4.5],
  ["success", "surface", 4.5],
  ["warning", "surface", 4.5],
  ["danger", "surface", 4.5],
  ["primary", "bg", 3],
];

// Figma values that miss 4.5:1, kept as designed and reported to the owner (Figma wins). The floor makes the test fail
// if they get worse. Dark `line-num` #7c6a9e on #1c023e is 3.91:1; line numbers are not needed to read the code.
const KNOWN_BELOW_AA = { "dark:line-num/surface": 3.5 };

for (const [theme, tokens] of Object.entries(THEMES)) {
  test(`${theme}: all 22 Figma colour tokens are defined`, () => {
    assert.deepEqual(Object.keys(tokens).sort(), [...TOKEN_NAMES].sort());
  });

  for (const [fg, bg, min] of PAIRS) {
    const floor = KNOWN_BELOW_AA[`${theme}:${fg}/${bg}`] ?? min;
    test(`${theme}: ${fg} on ${bg} is at least ${floor}:1`, () => {
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      assert.ok(ratio >= floor, `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} is ${ratio.toFixed(2)}:1`);
    });
  }
}

test("there are no syntax-highlighting tokens (S0-1)", () => {
  assert.doesNotMatch(css, /--(syntax|keyword|string|function|comment)/);
});
