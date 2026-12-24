import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import * as icons from "./index.js";

// jsdom replaces the global URL class, which fs rejects, so build plain paths.
const FIGMA_DIR = path.resolve(import.meta.dirname, "../../../../.claude/Plans/phase-5b-figma-icons");
const entries = Object.entries(icons);

test("all 15 Figma icons are exported", () => {
  assert.equal(entries.length, 15);
});

for (const [name, Component] of entries) {
  test(`${name} renders a decorative svg by default`, () => {
    const { container } = render(<Component />);
    const svg = container.querySelector("svg");
    assert.ok(svg);
    assert.equal(svg.getAttribute("aria-hidden"), "true");
    assert.equal(svg.getAttribute("viewBox"), "0 0 24 24");
    assert.equal(svg.getAttribute("width"), "16");
    assert.ok(svg.querySelectorAll("path").length > 0);
    for (const path of svg.querySelectorAll("path")) {
      assert.equal(path.getAttribute("stroke"), "currentColor");
      assert.equal(path.getAttribute("stroke-width"), "2");
    }
  });

  test(`${name} gets an accessible name from title`, () => {
    const { getByRole } = render(<Component title="Label" size={22} />);
    const svg = getByRole("img", { name: "Label" });
    assert.equal(svg.getAttribute("aria-hidden"), null);
    assert.equal(svg.getAttribute("width"), "22");
  });
}

// The export is local planning data (git-ignored); the check is skipped on a clone without it.
const haveExport = fs.existsSync(FIGMA_DIR);
test.skipIf(!haveExport)("every path `d` in the Figma export appears verbatim in its component", () => {
  for (const file of fs.readdirSync(FIGMA_DIR).filter((f) => f.endsWith(".svg"))) {
    const name = file.replace(".svg", "");
    const key = Object.keys(icons).find((k) => k.toLowerCase() === `${name}icon`);
    assert.ok(key, `no component for ${file}`);
    const expected = [...fs.readFileSync(path.join(FIGMA_DIR, file), "utf8").matchAll(/ d="([^"]+)"/g)].map(
      (m) => m[1],
    );
    const { container } = render(icons[key]({}));
    const actual = [...container.querySelectorAll("path")].map((p) => p.getAttribute("d"));
    assert.deepEqual(actual, expected, file);
  }
});
