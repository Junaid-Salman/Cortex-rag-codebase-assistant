import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkHostAndOrigin,
  defaultAllowedOrigins,
  deriveTag,
  isProtectedTag,
  resolveRepoFile,
  validateName,
  validateRepoPath,
  validateTag,
} from "./guards.js";

let tmp, root, outside;

before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cortex-guards-")));
  root = path.join(tmp, "repo");
  outside = path.join(tmp, "outside");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, "a.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, "src", "b.ts"), "export const b = 2;\n");
  fs.writeFileSync(path.join(root, "node_modules", "x.js"), "x\n");
  fs.writeFileSync(path.join(root, ".env"), "SECRET=1\n");
  fs.writeFileSync(path.join(root, "notes.txt"), "notes\n");
  fs.writeFileSync(path.join(outside, "secret.js"), "secret\n");
  fs.symlinkSync(path.join(outside, "secret.js"), path.join(root, "link.js"));
  fs.symlinkSync(outside, path.join(root, "linkdir"));
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const code = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
};

test("resolveRepoFile serves a file inside the root", () => {
  assert.equal(resolveRepoFile(root, "a.js"), path.join(root, "a.js"));
  assert.equal(resolveRepoFile(root, "src/b.ts"), path.join(root, "src", "b.ts"));
});

test("resolveRepoFile rejects traversal, absolute, backslash, NUL, encoded and empty paths", () => {
  for (const p of [
    "../x.js",
    "src/../../x.js",
    "/etc/passwd",
    path.join(root, "a.js"),
    "src\\b.ts",
    "a.js\0",
    "%2e%2e%2fx.js",
    "%2e%2e/x.js",
    "",
    "src//b.ts",
  ]) {
    assert.equal(
      code(() => resolveRepoFile(root, p)),
      "BAD_PATH",
      JSON.stringify(p),
    );
  }
});

test("resolveRepoFile rejects node_modules, .env and non-source files", () => {
  assert.equal(
    code(() => resolveRepoFile(root, "node_modules/x.js")),
    "BAD_PATH",
  );
  assert.equal(
    code(() => resolveRepoFile(root, ".env")),
    "BAD_PATH",
  );
  assert.equal(
    code(() => resolveRepoFile(root, "notes.txt")),
    "BAD_PATH",
  );
});

test("resolveRepoFile rejects a symlink that points outside the root", () => {
  assert.equal(
    code(() => resolveRepoFile(root, "link.js")),
    "BAD_PATH",
  );
  assert.equal(
    code(() => resolveRepoFile(root, "linkdir/secret.js")),
    "BAD_PATH",
  );
});

test("resolveRepoFile: missing file is NOT_FOUND", () => {
  assert.equal(
    code(() => resolveRepoFile(root, "nope.js")),
    "NOT_FOUND",
  );
});

test("validateRepoPath: relative, missing, file, and allow-list", () => {
  assert.equal(
    code(() => validateRepoPath("repo")),
    "BAD_REPO_PATH",
  );
  assert.equal(
    code(() => validateRepoPath(path.join(tmp, "missing"))),
    "BAD_REPO_PATH",
  );
  assert.equal(
    code(() => validateRepoPath(path.join(root, "a.js"))),
    "BAD_REPO_PATH",
  );
  assert.equal(
    code(() => validateRepoPath(7)),
    "BAD_REPO_PATH",
  );
  assert.equal(validateRepoPath(root), root);
  assert.equal(validateRepoPath(root, { allowRoots: [tmp] }), root);
  assert.equal(
    code(() => validateRepoPath(outside, { allowRoots: [root] })),
    "BAD_REPO_PATH",
  );
  // A symlink inside the allowed root that points outside it is rejected too.
  assert.equal(
    code(() => validateRepoPath(path.join(root, "linkdir"), { allowRoots: [root] })),
    "BAD_REPO_PATH",
  );
});

test("validateName / deriveTag / validateTag / isProtectedTag", () => {
  assert.equal(validateName("my-repo.v2"), "my-repo.v2");
  for (const n of ["", "A", "a/b", "..", "-x", "x-naive", "a".repeat(64), 5]) {
    assert.equal(
      code(() => validateName(n)),
      "BAD_NAME",
      String(n),
    );
  }
  assert.equal(deriveTag("shop", "ast"), "shop");
  assert.equal(deriveTag("shop", "naive"), "shop-naive");
  assert.equal(
    code(() => deriveTag("shop", "x")),
    "BAD_REQUEST",
  );
  assert.equal(validateTag("shop-naive"), "shop-naive");
  for (const t of ["a/b", "..", "Upper", ""])
    assert.equal(
      code(() => validateTag(t)),
      "BAD_TAG",
      t,
    );
  const ds = { repo: "social-network" };
  assert.equal(isProtectedTag("social-network", ds), true);
  assert.equal(isProtectedTag("social-network-naive", ds), true);
  assert.equal(isProtectedTag("shop", ds), false);
  assert.equal(isProtectedTag("shop", null), false);
});

// ---- Host / Origin matrix ----

const PORT = 3030;
const opts = (allowedOrigins = defaultAllowedOrigins(PORT)) => ({ getPort: () => PORT, allowedOrigins });
const req = (headers) => ({ headers });

test("checkHostAndOrigin: own hosts allowed, missing Origin allowed", () => {
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "127.0.0.1:3030" }), opts())),
    null,
  );
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "localhost:3030" }), opts())),
    null,
  );
});

test("checkHostAndOrigin: foreign Host is 403 FORBIDDEN_HOST", () => {
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "evil.com" }), opts())),
    "FORBIDDEN_HOST",
  );
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "127.0.0.1:9999" }), opts())),
    "FORBIDDEN_HOST",
  );
  assert.equal(
    code(() => checkHostAndOrigin(req({}), opts())),
    "FORBIDDEN_HOST",
  );
});

test("checkHostAndOrigin: Vite proxy Host localhost:5173 allowed only when that origin is allowed", () => {
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "localhost:5173" }), opts())),
    null,
  );
  const without = opts(["http://127.0.0.1:3030"]);
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "localhost:5173" }), without)),
    "FORBIDDEN_HOST",
  );
});

test("checkHostAndOrigin: Origin must be allowed when present", () => {
  const ok = req({ host: "127.0.0.1:3030", origin: "http://localhost:5173" });
  assert.equal(
    code(() => checkHostAndOrigin(ok, opts())),
    null,
  );
  const bad = req({ host: "127.0.0.1:3030", origin: "http://evil.com" });
  assert.equal(
    code(() => checkHostAndOrigin(bad, opts())),
    "FORBIDDEN_ORIGIN",
  );
  const nullOrigin = req({ host: "127.0.0.1:3030", origin: "null" });
  assert.equal(
    code(() => checkHostAndOrigin(nullOrigin, opts())),
    "FORBIDDEN_ORIGIN",
  );
});

test("checkHostAndOrigin reads the port late (getPort)", () => {
  let port = 0;
  const o = { getPort: () => port, allowedOrigins: [] };
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "127.0.0.1:4444" }), o)),
    "FORBIDDEN_HOST",
  );
  port = 4444;
  assert.equal(
    code(() => checkHostAndOrigin(req({ host: "127.0.0.1:4444" }), o)),
    null,
  );
});
