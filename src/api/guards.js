import fs from "node:fs";
import path from "node:path";
import { ApiError } from "./errors.js";
import { SKIP_DIRS, SOURCE_EXTENSIONS } from "../ingest/loadRepo.js";

/** Origins the browser UI may use: the Vite dev server and the API's own origins. */
export function defaultAllowedOrigins(port) {
  return ["http://localhost:5173", "http://127.0.0.1:5173", `http://127.0.0.1:${port}`, `http://localhost:${port}`];
}

/**
 * Reject requests from foreign hosts (DNS rebinding) and foreign web origins
 * (CSRF). `Host` must be the server's own `127.0.0.1:<port>` / `localhost:<port>`
 * or the host of an allowed origin (Vite's dev proxy forwards
 * `Host: localhost:5173`). `Origin`, when present, must be allowed; requests
 * without one (curl, same-origin GET) pass.
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {{ getPort: () => number, allowedOrigins: string[] }} opts
 */
export function checkHostAndOrigin(req, { getPort, allowedOrigins }) {
  const port = getPort();
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  for (const o of allowedOrigins) {
    try {
      hosts.add(new URL(o).host.toLowerCase());
    } catch {
      // A malformed entry grants nothing.
    }
  }
  const host = String(req.headers.host ?? "").toLowerCase();
  if (!hosts.has(host)) {
    throw new ApiError(403, "FORBIDDEN_HOST", "Host header is not allowed.", {
      hint: "Use http://127.0.0.1 or http://localhost, or add the host's origin to CORTEX_ALLOWED_ORIGINS.",
    });
  }
  const origin = req.headers.origin;
  if (origin !== undefined && !allowedOrigins.includes(origin)) {
    throw new ApiError(403, "FORBIDDEN_ORIGIN", "Origin is not allowed.", {
      hint: "Add the origin to CORTEX_ALLOWED_ORIGINS if it is your own UI.",
    });
  }
}

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/;

/** A repo name for a new index. `-naive` is reserved for the baseline twin. */
export function validateName(name) {
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    throw new ApiError(400, "BAD_NAME", "Name must be lowercase letters, digits, '.', '_' or '-' (max 63 chars).");
  }
  if (name.endsWith("-naive")) {
    throw new ApiError(
      400,
      "BAD_NAME",
      "Name must not end with '-naive'; that suffix is added for the baseline index.",
    );
  }
  return name;
}

/** `<name>` for the AST index, `<name>-naive` for the baseline. */
export function deriveTag(name, chunker) {
  validateName(name);
  if (chunker === "ast") return name;
  if (chunker === "naive") return `${name}-naive`;
  throw new ApiError(400, "BAD_REQUEST", 'chunker must be "ast" or "naive".');
}

/**
 * A tag used in `:tag` routes. The CLI accepts any string, so a tag indexed
 * from the CLI outside these rules is not reachable through the API.
 */
export function validateTag(tag) {
  if (typeof tag !== "string" || !NAME_RE.test(tag)) {
    throw new ApiError(400, "BAD_TAG", "Tag must be lowercase letters, digits, '.', '_' or '-' (max 63 chars).");
  }
  return tag;
}

/** Eval tags (`dataset.repo` and its `-naive` twin) may only be re-indexed from the CLI. */
export function isProtectedTag(tag, dataset) {
  const repo = dataset?.repo;
  return Boolean(repo) && (tag === repo || tag === `${repo}-naive`);
}

const isInside = (root, target) => target === root || target.startsWith(root + path.sep);

/**
 * An existing absolute directory, optionally inside `allowRoots`
 * (`CORTEX_REPO_ROOTS`). Returns its real path.
 *
 * @param {unknown} p
 * @param {{ allowRoots?: string[] }} [opts]
 */
export function validateRepoPath(p, { allowRoots = [] } = {}) {
  const bad = (message) => new ApiError(400, "BAD_REPO_PATH", message);
  if (typeof p !== "string" || p === "" || p.includes("\0")) throw bad("repoPath must be a non-empty string.");
  if (!path.isAbsolute(p)) throw bad("repoPath must be an absolute path.");
  let real;
  try {
    real = fs.realpathSync(p);
  } catch {
    throw bad("repoPath does not exist.");
  }
  if (!fs.statSync(real).isDirectory()) throw bad("repoPath is not a directory.");
  if (allowRoots.length > 0) {
    const roots = allowRoots.flatMap((r) => {
      try {
        return [fs.realpathSync(r)];
      } catch {
        return [];
      }
    });
    if (!roots.some((r) => isInside(r, real))) {
      throw bad("repoPath is outside the directories allowed by CORTEX_REPO_ROOTS.");
    }
  }
  return real;
}

/**
 * Resolve a repo-relative path to a real file inside `root` that the indexer
 * would also have considered (not under a skipped directory, source extension).
 * Returns the absolute real path.
 *
 * @param {string} root registered repo root
 * @param {unknown} relPath
 */
export function resolveRepoFile(root, relPath) {
  const bad = () => new ApiError(400, "BAD_PATH", "Path is not allowed.");
  if (typeof relPath !== "string" || relPath === "" || relPath.includes("\0") || relPath.includes("\\")) throw bad();
  if (path.isAbsolute(relPath) || relPath.startsWith("/")) throw bad();

  // Check the raw value and its decoded form, so `%2e%2e%2f` cannot slip through.
  const forms = [relPath];
  try {
    forms.push(decodeURIComponent(relPath));
  } catch {
    throw bad();
  }
  for (const f of forms) {
    if (f.includes("\0") || f.includes("\\") || f.startsWith("/")) throw bad();
    if (f.split("/").some((s) => s === ".." || s === "")) throw bad();
  }

  const segments = relPath.split("/");
  if (segments.some((s) => SKIP_DIRS.has(s))) throw bad();
  if (!SOURCE_EXTENSIONS.has(path.extname(relPath))) throw bad();

  const realRoot = fs.realpathSync(root);
  let real;
  try {
    real = fs.realpathSync(path.join(realRoot, relPath));
  } catch {
    throw new ApiError(404, "NOT_FOUND", "File not found.");
  }
  // After symlinks are resolved the file must still be inside the root, and
  // its real location must pass the same filters.
  if (!isInside(realRoot, real)) throw bad();
  const realSegments = path.relative(realRoot, real).split(path.sep);
  if (realSegments.some((s) => SKIP_DIRS.has(s))) throw bad();
  if (!SOURCE_EXTENSIONS.has(path.extname(real))) throw bad();
  if (!fs.statSync(real).isFile()) throw bad();
  return real;
}
