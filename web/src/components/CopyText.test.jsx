import { test } from "vitest";
import assert from "node:assert/strict";
import { render } from "@testing-library/react";
import CopyText from "./CopyText.jsx";

test("backtick spans become <code>; the rest is text", () => {
  const { container } = render(
    <p>
      <CopyText text="Run `npm run api` then `x`." />
    </p>,
  );
  assert.deepEqual(
    [...container.querySelectorAll("code")].map((c) => c.textContent),
    ["npm run api", "x"],
  );
  assert.equal(container.textContent, "Run npm run api then x.");
});

test("an unmatched backtick stays literal; empty and non-string input renders nothing", () => {
  const { container } = render(
    <p>
      <CopyText text="odd ` tick" />
      <CopyText text="" />
      <CopyText text={undefined} />
    </p>,
  );
  assert.equal(container.textContent, "odd ` tick");
});

test("HTML in the text is not parsed into elements", () => {
  const { container } = render(
    <p>
      <CopyText text="<img src=x onerror=alert(1)> `ok`" />
    </p>,
  );
  assert.equal(container.querySelector("img"), null);
  assert.match(container.textContent, /<img src=x onerror=alert\(1\)> ok/);
});
