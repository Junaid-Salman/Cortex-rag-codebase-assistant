import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AskProvider from "../state/AskProvider.jsx";
import { stubApi } from "../test/fakeApi.js";
import Rail from "./Rail.jsx";

beforeEach(() => stubApi());
afterEach(() => vi.unstubAllGlobals());

async function mount(route) {
  await act(async () => {
    render(
      <AskProvider>
        <Rail route={route} />
      </AskProvider>,
    );
  });
}

test("Repos and Ask are links; the current route has aria-current", async () => {
  await mount("ask");
  assert.equal(screen.getByRole("link", { name: "Ask" }).getAttribute("aria-current"), "page");
  assert.equal(screen.getByRole("link", { name: "Repos" }).getAttribute("aria-current"), null);
  assert.equal(screen.getByRole("link", { name: "Repos" }).getAttribute("href"), "#/repos");
});

test("Lab is a link to #/lab, and aria-current follows the Lab route (Q25 tooltip is gone)", async () => {
  await mount("lab");
  const lab = screen.getByRole("link", { name: "Lab" });
  assert.equal(lab.getAttribute("href"), "#/lab");
  assert.equal(lab.getAttribute("aria-current"), "page");
  assert.equal(lab.getAttribute("aria-disabled"), null);
  assert.equal(screen.getByRole("link", { name: "Ask" }).getAttribute("aria-current"), null);
  for (let i = 0; i < 3; i++) await userEvent.tab(); // Repos, Ask, Lab
  assert.equal(document.activeElement, lab);
  assert.equal(screen.queryByRole("tooltip"), null);
});

test("Lab is not current on another route", async () => {
  await mount("repos");
  assert.equal(screen.getByRole("link", { name: "Lab" }).getAttribute("aria-current"), null);
});
