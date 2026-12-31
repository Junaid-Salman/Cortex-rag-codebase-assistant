import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import HealthProvider from "../state/HealthProvider.jsx";
import { HEALTH_OK, stubApi } from "../test/fakeApi.js";
import ApiBanner from "./ApiBanner.jsx";

afterEach(() => vi.unstubAllGlobals());

async function mount() {
  await act(async () => {
    render(
      <HealthProvider>
        <ApiBanner />
      </HealthProvider>,
    );
  });
}

test("renders nothing while the API answers", async () => {
  stubApi();
  await mount();
  assert.equal(screen.queryByRole("alert"), null);
});

test("API not running: banner with the command to start it; Check again recovers", async () => {
  const api = stubApi();
  api.down = true;
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
  await mount();
  assert.ok(screen.getByRole("alert"));
  assert.ok(screen.getByText("Cortex's API isn't running"));
  assert.ok(screen.getByText("$ npm run api"));
  api.down = false;
  api.health = HEALTH_OK;
  await userEvent.click(screen.getByRole("button", { name: "Check again" }));
  assert.equal(screen.queryByRole("alert"), null);
});

test("an API that rejects this page's address names CORTEX_ALLOWED_ORIGINS", async () => {
  const api = stubApi();
  api.extra = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: "FORBIDDEN_HOST", message: "m", hint: null } }), { status: 403 }),
    ),
  );
  await mount();
  assert.ok(screen.getByText("The API rejects this page's address"));
  assert.ok(screen.getByText(/CORTEX_ALLOWED_ORIGINS/));
});

test("the start command in the banner text is <code>, not literal backticks", async () => {
  const api = stubApi();
  api.down = true;
  await mount();
  const banner = screen.getByRole("alert");
  assert.equal(banner.querySelector("code").textContent, "npm run api");
  assert.doesNotMatch(banner.textContent, /`/);
});
