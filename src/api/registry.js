import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Default location: `<cortex root>/.cortex/registry.json`, or `$CORTEX_DATA_DIR/registry.json`. */
export function defaultRegistryFile() {
  const dir = process.env.CORTEX_DATA_DIR || path.resolve(here, "../../.cortex");
  return path.join(dir, "registry.json");
}

const DEFAULTS = {
  chunker: "ast",
  repoPath: null,
  state: "ready",
  indexedAt: null,
  attached: false,
  pid: null,
  lastJob: null,
};

/** Is a process with this PID alive? (signal 0 only checks) */
export function pidIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM"; // exists but not ours
  }
}

/**
 * Local tag -> repo root store. Chunks and graph rows keep only repo-relative
 * paths, so the file endpoint needs the root from here. Git-ignored local
 * config, not a database. Writes are atomic (temp file + rename).
 *
 * Entry: `{ tag, name, chunker, repoPath, state: "ready"|"indexing"|"partial", indexedAt|null, attached, pid|null, lastJob, orphan? }`.
 *
 * @param {{ file?: string }} [opts]
 */
export function createRegistry({ file = defaultRegistryFile() } = {}) {
  function read() {
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return { version: 1, repos: {} };
      throw err;
    }
    const data = JSON.parse(text);
    if (data?.version !== 1 || typeof data.repos !== "object") throw new Error(`Unrecognised registry file: ${file}`);
    return data;
  }

  function write(data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }

  return {
    file,
    list: () => Object.values(read().repos),
    get: (tag) => read().repos[tag] ?? null,
    /** Create or merge an entry; returns the stored entry. */
    upsert(tag, patch) {
      const data = read();
      const prev = data.repos[tag] ?? { tag, name: tag, ...DEFAULTS };
      data.repos[tag] = { ...prev, ...patch, tag };
      write(data);
      return data.repos[tag];
    },
    /**
     * Boot-time check of entries left `indexing` by a previous server run.
     * A live recorded child PID keeps the tag `indexing` and flags it
     * `orphan` (the child still writes to it); a dead or missing PID means
     * the job was interrupted, so the tag is `partial`.
     *
     * @param {{ isAlive?: (pid: number) => boolean }} [opts]
     * @returns {{ tag: string, outcome: "orphan"|"partial" }[]}
     */
    recoverOnBoot({ isAlive = pidIsAlive } = {}) {
      const data = read();
      const changes = [];
      for (const entry of Object.values(data.repos)) {
        if (entry.state !== "indexing") {
          if (entry.orphan) delete entry.orphan;
          continue;
        }
        if (entry.pid && isAlive(entry.pid)) {
          entry.orphan = true;
          changes.push({ tag: entry.tag, outcome: "orphan" });
        } else {
          entry.state = "partial";
          entry.lastJob = "interrupted";
          entry.pid = null;
          delete entry.orphan;
          changes.push({ tag: entry.tag, outcome: "partial" });
        }
      }
      if (changes.length > 0) write(data);
      return changes;
    },
  };
}
