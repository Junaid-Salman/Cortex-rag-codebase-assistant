import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AttachDialog from "./AttachDialog.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const err = (code, status, extra = {}) =>
  json({ error: { code, message: `${code} message`, hint: null, ...extra } }, status);
afterEach(() => vi.unstubAllGlobals());

/** Route POST /repos through `post(body)`; GET /repos/:tag through `get(tag)`. */
function stub({ post, get = () => json({ tag: "t", registered: false, chunks: 50, graphRows: 407 }) }) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      calls.push([url, init]);
      if (url === "/api/v1/repos" && init?.method === "POST") return post(JSON.parse(init.body));
      const m = /^\/api\/v1\/repos\/([^/]+)$/.exec(url);
      if (m) return get(m[1]);
      throw new Error(url);
    }),
  );
  return calls;
}

async function mount(props = {}) {
  const handlers = { onClose: vi.fn(), onAttached: vi.fn() };
  render(<AttachDialog {...handlers} {...props} />);
  await act(async () => {});
  return handlers;
}
async function fill(tag, folder) {
  await userEvent.type(screen.getByLabelText("Index tag"), tag);
  await userEvent.type(screen.getByLabelText("Folder"), folder);
}
const attach = () => userEvent.click(screen.getByRole("button", { name: "Attach" }));

test("tabbing out of the tag field previews the index's counts", async () => {
  stub({ post: () => json({}) });
  await mount();
  await userEvent.type(screen.getByLabelText("Index tag"), "social-network");
  await userEvent.tab();
  assert.ok(await screen.findByText("50 chunks · 407 graph rows"));
});

test("attaching sends tag and folder, with no replace, then reports success and closes", async () => {
  const calls = stub({ post: () => json({ tag: "t" }, 201) });
  const { onAttached, onClose } = await mount();
  await fill("t", "/home/u/t");
  await attach();
  const post = calls.find(([, init]) => init?.method === "POST");
  assert.deepEqual(JSON.parse(post[1].body), { tag: "t", repoPath: "/home/u/t" });
  assert.equal(onAttached.mock.calls.length, 1);
  assert.equal(onClose.mock.calls.length, 1);
});

test("TAG_IN_USE from attach says the tag is being indexed (not 'a question is being answered')", async () => {
  stub({ post: () => err("TAG_IN_USE", 409, { details: { tag: "t" } }) });
  await mount();
  await fill("t", "/home/u/t");
  await attach();
  assert.ok(await screen.findByText("t is being indexed. Attach the folder once the job finishes."));
  assert.equal(screen.queryByText(/question is being answered/), null);
});

test("ROOT_MISMATCH lists the first five missing files", async () => {
  const missing = ["a.js", "b.js", "c.js", "d.js", "e.js", "f.js"];
  stub({ post: () => err("ROOT_MISMATCH", 400, { details: { checked: 20, missing } }) });
  await mount();
  await fill("t", "/wrong");
  await attach();
  assert.ok(await screen.findByText("These files weren't found in that folder"));
  for (const f of missing.slice(0, 5)) assert.ok(screen.getByText(f));
  assert.equal(screen.queryByText("f.js"), null);
  assert.ok(screen.getByText("Checked 20 files from the index."));
});

test("UNKNOWN_TAG names the tag", async () => {
  stub({ post: () => err("UNKNOWN_TAG", 404, { details: { tag: "nope" } }) });
  await mount();
  await fill("nope", "/x");
  await attach();
  assert.ok(await screen.findByText("No index called nope in Supabase."));
});

test("ALREADY_REGISTERED needs the typed tag, then repeats with replace equal to the tag", async () => {
  const bodies = [];
  stub({
    post: (body) => {
      bodies.push(body);
      return body.replace
        ? json({ tag: "t" }, 201)
        : err("ALREADY_REGISTERED", 409, { details: { tag: "t", repoPath: "/old" } });
    },
  });
  const { onAttached } = await mount();
  await fill("t", "/home/u/t");
  await attach();
  const confirm = await screen.findByRole("button", { name: "Replace folder" });
  assert.equal(confirm.disabled, true);
  assert.equal(bodies.length, 1, "no replace sent yet");
  await userEvent.type(screen.getByLabelText("Type t to confirm"), "T");
  assert.equal(confirm.disabled, true);
  await userEvent.clear(screen.getByLabelText("Type t to confirm"));
  await userEvent.type(screen.getByLabelText("Type t to confirm"), "t");
  await userEvent.click(confirm);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].replace, "t");
  assert.equal(onAttached.mock.calls.length, 1);
});

test("an unknown error shows the API message and hint", async () => {
  stub({ post: () => err("SOMETHING_NEW", 500, { message: "Odd failure.", hint: "Retry later." }) });
  await mount();
  await fill("t", "/x");
  await attach();
  assert.ok(await screen.findByText("Odd failure."));
  assert.ok(screen.getByText("Retry later."));
});

test("Attach stays disabled until both fields are filled; Esc closes", async () => {
  stub({ post: () => json({}) });
  const { onClose } = await mount();
  assert.equal(screen.getByRole("button", { name: "Attach" }).disabled, true);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  assert.equal(onClose.mock.calls.length, 1);
});

test("DI-12 (8): closing the dialog before a blur lookup resolves sets no state and shows no error text", async () => {
  let release;
  stub({
    post: () => json({}),
    get: () =>
      new Promise((resolve) => {
        release = () => resolve(err("UNKNOWN_TAG", 404));
      }),
  });
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const view = render(<AttachDialog onClose={vi.fn()} onAttached={vi.fn()} />);
  await userEvent.type(screen.getByLabelText("Index tag"), "gone");
  await userEvent.tab(); // blur starts the lookup
  view.unmount(); // the dialog closes before it answers
  await act(async () => release());
  assert.equal(spy.mock.calls.length, 0, "no warning from a late state update");
  assert.equal(screen.queryByText(/No index called/), null);
  spy.mockRestore();
});
