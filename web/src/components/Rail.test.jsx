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

test("Lab is aria-disabled, has no href, and shows its tooltip on keyboard focus (Q25)", async () => {
  await mount("repos");
  const lab = screen.getByText("Lab").closest("[aria-disabled]");
  assert.equal(lab.getAttribute("aria-disabled"), "true");
  assert.equal(lab.getAttribute("href"), null);
  assert.equal(screen.queryByRole("tooltip"), null);
  await userEvent.tab(); // Repos
  await userEvent.tab(); // Ask
  await userEvent.tab(); // Lab
  assert.equal(document.activeElement, lab);
  assert.equal(screen.getByRole("tooltip").textContent, "Lab arrives in the next update");
  await userEvent.tab();
  assert.equal(screen.queryByRole("tooltip"), null);
});
