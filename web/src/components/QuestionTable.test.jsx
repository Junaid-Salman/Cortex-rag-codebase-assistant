import { test } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { questionRows } from "../lib/labData.js";
import { QUESTIONS, runPayload } from "../test/fakeEval.js";
import QuestionTable from "./QuestionTable.jsx";

const CONFIGS = ["naive", "ast", "graph", "hybrid"];
const run = (opts) => runPayload("eval-2026-10-16T11-54-48-975Z", opts);
const rowsOf = (payload, questions = QUESTIONS) => questionRows(payload.perQuestion["5"], questions, CONFIGS);

const table = (props = {}) => (
  <QuestionTable rows={rowsOf(run())} configs={CONFIGS} k={5} compare={null} ask={null} {...props} />
);
const expand = (id) => fireEvent.click(screen.getByRole("button", { name: `Expand ${id}` }));

test("rows follow dataset order and each shows its recall per config with a tone dot", () => {
  render(table());
  assert.deepEqual(
    [...document.querySelectorAll("tbody th button")].map((b) => b.textContent),
    ["s01", "s02", "t02", "c01"],
  );
  const t02 = screen.getByText("Who calls protect?").closest("tr");
  assert.deepEqual(
    within(t02)
      .getAllByRole("cell")
      .slice(2)
      .map((c) => c.textContent),
    ["0.50", "0.50", "0.00", "1.00"],
  );
  assert.deepEqual(
    [...t02.querySelectorAll("[data-tone]")].map((d) => d.dataset.tone),
    ["danger", "danger", "danger", "success"],
  );
  const c01 = screen.getByText("Trace post creation.").closest("tr");
  assert.ok(
    [...c01.querySelectorAll("[data-tone]")].some((d) => d.dataset.tone === "warning" || d.dataset.tone === "danger"),
  );
  assert.deepEqual(
    within(screen.getByRole("table"))
      .getAllByRole("columnheader")
      .map((h) => h.textContent),
    ["Q", "Type", "Question · recall per config", ...CONFIGS],
  );
});

test("the amber tone is used for 0.5 < recall < 1", () => {
  const rows = rowsOf(run());
  rows[0].byConfig.naive = { ...rows[0].byConfig.naive, recall: 0.75 };
  render(table({ rows }));
  const first = document.querySelector("tbody tr");
  assert.equal(first.querySelectorAll("[data-tone]")[0].dataset.tone, "warning");
});

test("the expand button toggles the drill-down by keyboard and keeps aria-expanded / aria-controls in step", async () => {
  render(table());
  const button = screen.getByRole("button", { name: "Expand t02" });
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(button.getAttribute("aria-controls"), null);
  button.focus();
  await userEvent.keyboard("{Enter}");
  const open = screen.getByRole("button", { name: "Collapse t02" });
  assert.equal(open.getAttribute("aria-expanded"), "true");
  const panel = screen.getByRole("region", { name: "Details for t02" });
  assert.equal(open.getAttribute("aria-controls"), panel.id);
  await userEvent.keyboard(" ");
  assert.equal(screen.queryByRole("region", { name: "Details for t02" }), null);
  assert.equal(screen.getByRole("button", { name: "Expand t02" }).getAttribute("aria-expanded"), "false");
});

test("the drill-down shows expected files, a ranked list per config with marks, metrics and the dataset evidence", () => {
  render(table());
  expand("t02");
  const panel = screen.getByRole("region", { name: "Details for t02" });
  const expectedCol = within(panel).getByRole("heading", { name: "Expected files" }).closest("section");
  assert.deepEqual(
    within(expectedCol)
      .getAllByRole("listitem")
      .map((li) => li.textContent.replace("Open in Ask", "")),
    ["routes/a.js", "routes/files.js"],
  );
  const hybrid = within(panel).getByRole("region", { name: "Retrieved by hybrid" });
  const items = within(hybrid).getAllByRole("listitem");
  assert.equal(items.length, 2);
  assert.equal(within(items[0]).getByRole("img").getAttribute("aria-label"), "expected");
  const naive = within(panel).getByRole("region", { name: "Retrieved by naive" });
  assert.equal(
    within(within(naive).getAllByRole("listitem")[1]).getByRole("img").getAttribute("aria-label"),
    "not expected",
  );
  assert.match(within(naive).getByText(/^hit 100% · recall 0\.50/).textContent, /precision 0\.50 · RR 1\.00/);
  assert.ok(within(panel).getByText("Evidence (from the dataset)"));
  assert.ok(within(panel).getByText("protect is called from two routers."));
});

test("a graph list of 12 files shows 12 ranked items and the note that configs can retrieve more than k", () => {
  render(table());
  expand("t02");
  const graph = screen.getByRole("region", { name: "Retrieved by graph" });
  const items = within(graph).getAllByRole("listitem");
  assert.equal(items.length, 12);
  assert.deepEqual(
    items.map((li) => li.querySelector("span").textContent),
    Array.from({ length: 12 }, (_, i) => String(i + 1)),
  );
  assert.ok(
    screen.getByText(/Graph documents list every file they surface, so a config can retrieve more than k = 5 files/),
  );
});

test("an empty retrieved list says 'Nothing retrieved'; no note when no list is longer than k", () => {
  render(table());
  expand("s01");
  const graph = screen.getByRole("region", { name: "Retrieved by graph" });
  assert.ok(within(graph).getByText("Nothing retrieved"));
  assert.equal(within(graph).queryAllByRole("listitem").length, 0);
  assert.equal(screen.queryByText(/retrieve more than k/), null);
});

test("a question that is not in today's dataset says so, and its expected files come from the saved row", () => {
  render(
    table({
      rows: rowsOf(
        run(),
        QUESTIONS.filter((q) => q.id !== "t02"),
      ),
    }),
  );
  const row = screen.getByRole("button", { name: "Expand t02" }).closest("tr");
  assert.ok(within(row).getByText("Question not in the current dataset"));
  expand("t02");
  assert.equal(screen.getAllByText("Question not in the current dataset").length, 2, "row and evidence");
  assert.ok(screen.getAllByText("routes/files.js").length >= 1);
});

test("the 'Only where configs differ' filter hides rows whose recall is equal in every config", () => {
  render(table());
  assert.ok(screen.getByText("4 of 4 questions"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Only where configs differ" }));
  assert.deepEqual(
    [...document.querySelectorAll("tbody th button")].map((b) => b.textContent),
    ["s01", "t02", "c01"],
  );
  assert.ok(screen.getByText("3 of 4 questions"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Only where configs differ" }));
  assert.equal(document.querySelectorAll("tbody th button").length, 4);
});

test("'changed vs <date>' appears only on rows whose recall differs from the compared run", () => {
  const other = rowsOf(run({ t02Hybrid: 0.5 }));
  render(table({ compare: { label: "15 Oct", rows: other } }));
  const badges = screen.getAllByText("changed vs 15 Oct");
  assert.equal(badges.length, 1);
  assert.match(badges[0].closest("tr").textContent, /Who calls protect\?/);
});

test("no badge without a compare run, and none when nothing differs", () => {
  const { unmount } = render(table());
  assert.equal(screen.queryByText(/changed vs/), null);
  unmount();
  render(table({ compare: { label: "15 Oct", rows: rowsOf(run()) } }));
  assert.equal(screen.queryByText(/changed vs/), null);
});

test("Open in Ask: an enabled link with the tag and an encoded file param and the lines-may-have-moved tooltip, selecting the tag on click", () => {
  const open = vi_fn();
  render(table({ ask: { status: "ready", tag: "social-network", open } }));
  expand("t02");
  const link = screen.getAllByRole("link", { name: "Open routes/files.js in Ask" })[0];
  assert.equal(link.getAttribute("href"), "#/ask?tag=social-network&file=routes%2Ffiles.js");
  assert.equal(link.getAttribute("title"), "Lines may have moved since this run");
  fireEvent.click(link);
  assert.equal(open.calls, 1);
});

test("Open in Ask is hidden without a registered folder and disabled with a tooltip while indexing or busy", () => {
  const { unmount } = render(table({ ask: { status: "hidden", open: () => {} } }));
  expand("t02");
  assert.equal(screen.queryByText("Open in Ask"), null);
  unmount();
  for (const [status, tip] of [
    ["indexing", "Ask works once the index is ready"],
    ["busy", "Wait for the answer or stop it"],
  ]) {
    const view = render(table({ ask: { status, open: () => {} } }));
    expand("t02");
    const disabled = screen.getAllByText("Open in Ask")[0];
    assert.equal(disabled.getAttribute("aria-disabled"), "true");
    assert.equal(disabled.getAttribute("title"), tip);
    assert.equal(screen.queryByRole("link", { name: /in Ask/ }), null);
    view.unmount();
  }
});

function vi_fn() {
  const fn = () => {
    fn.calls += 1;
  };
  fn.calls = 0;
  return fn;
}
