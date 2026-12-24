import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import HealthProvider from "../state/HealthProvider.jsx";
import { HEALTH_OK, stubApi } from "../test/fakeApi.js";
import HealthPill from "./HealthPill.jsx";

afterEach(() => vi.unstubAllGlobals());

async function mount() {
  await act(async () => {
    render(
      <HealthProvider>
        <HealthPill />
      </HealthProvider>,
    );
  });
}
const states = () =>
  Object.fromEntries([...screen.getAllByRole("listitem")].map((li) => [li.textContent, li.dataset.state]));

test("all probes up", async () => {
  stubApi();
  await mount();
  assert.deepEqual(states(), {
    "Ollama: up": "up",
    "llama3.1:8b: up": "up",
    "nomic-embed-text: up": "up",
    "Supabase: up": "up",
  });
});

test("a down probe and a missing model are shown as down", async () => {
  stubApi({
    health: {
      ok: true,
      ollama: { up: true, models: { "llama3.1:8b": true, "nomic-embed-text": false } },
      supabase: { up: false },
    },
  });
  await mount();
  const s = states();
  assert.equal(s["Ollama: up"], "up");
  assert.equal(s["nomic-embed-text: down"], "down");
  assert.equal(s["Supabase: down"], "down");
});

test("an unreachable API greys every dot and says so", async () => {
  const api = stubApi();
  api.down = true;
  await mount();
  assert.ok(screen.getByText("API offline"));
  for (const state of Object.values(states())) assert.equal(state, "unknown");
});

test("clicking re-probes and recovers", async () => {
  const api = stubApi();
  api.down = true;
  await mount();
  assert.ok(screen.getByText("API offline"));
  api.down = false;
  api.health = HEALTH_OK;
  await userEvent.click(screen.getByRole("button"));
  assert.equal(screen.queryByText("API offline"), null);
  assert.equal(states()["Supabase: up"], "up");
});

test("polls every 30 s", async () => {
  vi.useFakeTimers();
  const api = stubApi();
  await mount();
  const count = () => api.calls.filter((u) => u === "/api/v1/health").length;
  assert.equal(count(), 1);
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  assert.equal(count(), 2);
  vi.useRealTimers();
});
