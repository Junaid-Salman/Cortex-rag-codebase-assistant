# Cortex API v1

Local HTTP/SSE API over the Cortex indexer, retrieval and QA chain. Started in Phase 5A (Step 6); later steps append the endpoints. It exists for the local web UI (Phase 5B/5C) and future clients; it is not a public service.

Base URL: `http://127.0.0.1:3030/api/v1` (port from `CORTEX_API_PORT`).

## Security model

- The server binds `127.0.0.1` only. There is no authentication; it relies on being local.
- **Host check (DNS rebinding):** `Host` must be the server's own `127.0.0.1:<port>` / `localhost:<port>`, or the host of an entry in `CORTEX_ALLOWED_ORIGINS`. The Vite dev server's proxy forwards `Host: localhost:5173`, which is accepted because `http://localhost:5173` is in the default allow-list. Otherwise `403 FORBIDDEN_HOST`.
- **Origin check (CSRF):** when an `Origin` header is present it must be in the allow-list, else `403 FORBIDDEN_ORIGIN`. Default allow-list: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://127.0.0.1:<port>`, `http://localhost:<port>`. Requests without `Origin` (curl, same-origin GET) pass.
- **JSON-only POSTs:** a request body must be sent with `Content-Type: application/json` (`415 BAD_CONTENT_TYPE` otherwise). This forces a CORS preflight from browsers, which is answered only for allowed origins. Bodies over 16 KB are refused (`413 BODY_TOO_LARGE`); malformed JSON is `400 BAD_JSON`.
- The Supabase service key and URL never appear in a response, SSE event or job log; they are scrubbed from every outgoing message.

## Error envelope

Every error response, whatever the status, has exactly this shape:

```json
{ "error": { "code": "BUSY", "message": "Another question is being answered.", "hint": "Wait or cancel it.", "details": { "tag": "social-network" } } }
```

`details` is optional and holds any extra data (tags, ids, counts); nothing is added at the top level. In an SSE stream, an `error` event carries the inner object (`{ code, message, hint, details? }`).

Codes defined so far (later steps add more):

| Code | Status | Meaning |
| --- | --- | --- |
| `BAD_JSON`, `BAD_REQUEST` | 400 | Malformed or invalid body |
| `BAD_CONTENT_TYPE` | 415 | POST body is not `application/json` |
| `BODY_TOO_LARGE` | 413 | Body over 16 KB |
| `BAD_TAG`, `BAD_NAME` | 400 | Tag or name outside `^[a-z0-9][a-z0-9._-]{0,62}$` (names also must not end in `-naive`) |
| `BAD_REPO_PATH` | 400 | Repo path missing, relative, not a directory, or outside `CORTEX_REPO_ROOTS` |
| `BAD_PATH` | 400 | File path outside the repo root, in a skipped directory, or not a source file |
| `NOT_FOUND` | 404 | File or resource does not exist |
| `FORBIDDEN_HOST`, `FORBIDDEN_ORIGIN` | 403 | Host / Origin check failed |
| `OLLAMA_UNAVAILABLE`, `MODEL_MISSING` | 503 | Ollama down, or a model not pulled (`details.model`) |
| `SUPABASE_UNAVAILABLE`, `SUPABASE_TRANSIENT` | 503 | Supabase unreachable (free tier pauses after a week idle), or a transient rejection worth retrying |
| `INTERNAL` | 500 | Anything unclassified; the cause is logged server-side only |

## Notes

- A tag indexed from the CLI outside the tag rules above is not reachable through `:tag` routes (the CLI accepts any string).

## Endpoints

All paths are under `/api/v1`. Errors use the envelope above. `:tag` must match the tag rules (`400 BAD_TAG`). Unknown paths are `404 NOT_FOUND`; a known path with the wrong method is `405 METHOD_NOT_ALLOWED` with an `Allow` header. CORS headers are sent only for allowed origins.

### `GET /health`

```json
{ "ok": true, "ollama": { "up": true, "models": { "llama3.1:8b": true, "nomic-embed-text": true } }, "supabase": { "up": true } }
```

A failing probe reports `up: false`; the endpoint itself still answers 200.

### `GET /repos`

`{ repos: [...] }`, one entry per registered tag: `{ tag, registered, name, chunker, repoPath, state ("ready"|"indexing"|"partial"), indexedAt, attached, chunks, graphRows, hasNaive, activeJob, protected, warnings }`. `chunks` / `graphRows` are live counts from Supabase (`null` with warning `COUNTS_UNAVAILABLE` when they cannot be read). `protected` is true for the eval tags. Warnings: `ORPHAN_JOB`, `PARTIAL_INDEX`, `COUNTS_UNAVAILABLE`.

### `GET /repos/:tag`

One entry as above, or `{ tag, registered: false, chunks, graphRows }` when only Supabase has the tag. `404 UNKNOWN_TAG` when neither does.

### `POST /repos`

Attach a repo folder to an already-indexed tag, without indexing. Body `{ tag, repoPath, replace? }`. This is how a CLI-indexed tag gets its root.

- `repoPath` must be an absolute existing directory, inside `CORTEX_REPO_ROOTS` when that is set (`400 BAD_REPO_PATH`).
- The tag must have chunks (`404 UNKNOWN_TAG`).
- Up to 20 distinct chunk source paths are checked against the folder; any missing is `400 ROOT_MISMATCH` (`details: { checked, missing }`, first 5).
- An existing registration is overwritten only with `replace` equal to the tag (`409 ALREADY_REGISTERED`, `400 CONFIRM_MISMATCH`); a tag being indexed is `409 TAG_IN_USE`.
- Saved with `attached: true` and `indexedAt: null`. Response `201` with the entry.

### `GET /repos/:tag/files`

`{ tag, files: [repo-relative paths] }` of the files the indexer considers. Needs a registered root (`409 NO_REPO_ROOT`, with a hint to `POST /repos`). The list is cached per root for 30 s (and dropped when the root directory's mtime changes); the underlying walk is synchronous.

### `GET /repos/:tag/file?path=&start=&end=`

```json
{ "path": "routes/followRoutes.js", "language": "javascript", "totalLines": 40, "startLine": 1, "endLine": 10,
  "lines": [{ "n": 1, "text": "..." }], "stale": null, "indexedAt": null }
```

`path` is repo-relative. Without `start`/`end` the whole file is returned; a range is clamped to the file (1-based, inclusive). Only files inside the registered root that the indexer would also read are served (not in `node_modules`, `.git`, `dist`, ...; source extensions only; symlinks are resolved first and must stay inside the root): `400 BAD_PATH`, `404 NOT_FOUND`. Over 1 MB: `413 FILE_TOO_LARGE`. `stale` is `true` when the file changed after `indexedAt`, `false` when not, and `null` when `indexedAt` is unknown (tags attached with `POST /repos`).

### `GET /repos/:tag/graph?symbol=<name>` or `?file=<path>`

Exactly one of `symbol` / `file`. Needs no registered root.

- `symbol`: `{ tag, symbol, definitions: [{ name, file, startLine, endLine }], ambiguous, callers: [{ file, line, scope }], callees: [{ name, callSites, definitions }], warnings }`
- `file`: `{ tag, file, symbolsInFile: [{ name, file, startLine, endLine }], imports: [{ specifier, resolvedFile, external }], importers: [{ file, specifier }], warnings }`

`startLine` / `endLine` are `null` when the graph row has no range. `warnings` holds `NO_GRAPH_ROWS` for an index without graph data (for example a `-naive` tag); `404 UNKNOWN_TAG` when the tag has no chunks either. Limits: the graph is name-based, so same-named functions in different files are all returned with `ambiguous: true`; importers are found by resolving relative import specifiers to real files, which is stricter than the retriever's basename matching.

### `POST /ask`

Ask a question; the answer is streamed as Server-Sent Events. Body `{ tag, question, promptVersion? }` (`question` 1-2000 characters; `promptVersion` `cited` (default) or `legacy`). Read the response with `fetch` and a stream reader (not `EventSource`: an automatic reconnect would restart a generation that can take minutes).

Before the stream opens, errors are plain JSON envelopes: `400 BAD_TAG` / `BAD_REQUEST`, `404 UNKNOWN_TAG`, `409 BUSY` (one ask at a time; `details: { tag, askId, startedAt }`), `409 TAG_INDEXING` (the tag's rows are being rebuilt), `409 ORPHAN_JOB`.

Events, in order:

| Event | Data |
| --- | --- |
| `retrieval` | `{ askId, tag, promptVersion, sources, surfacedFiles, warnings }`. `sources[]`: `{ rank, source, startLine, endLine, location, files, surfacedFiles, retrievers: ["vector"\|"graph"], vectorRank, graphRank, kind: "chunk"\|"graph", preview, text }`. `warnings`: `NO_GRAPH_ROWS` (index has no graph rows), `PARTIAL_INDEX` (interrupted or cancelled index). Keep `askId` to cancel. |
| `token` | `{ text }`, repeated |
| `done` | `{ answer, seconds, citationCheck, reason? }`. `citationCheck` is the saved-answer citation analysis (`files`, `nonexistentFiles`, `ungroundedFiles`, `lineCites`, `invalidLineCites`, ...); `null` with `reason: "NO_REPO_ROOT"` when no folder is registered for the tag (or `"REPO_NOT_FOUND"`). |
| `error` | `{ code, message, hint, details? }` (the envelope's inner object), e.g. `OLLAMA_UNAVAILABLE`, `MODEL_MISSING`, `SUPABASE_UNAVAILABLE`, `CANCELLED`. Ends the stream. |

Comment lines `: ping` arrive every 15 s while the model is silent (prompt evaluation on CPU can take minutes). Closing the connection cancels the ask: the server aborts the Ollama request itself. Transient Supabase `PGRST303` rejections are retried during retrieval, never after the first token.

### `GET /ask/status`

`{ busy, askId, tag, startedAt }` (`null`s when idle).

### `POST /ask/cancel`

Body optional: empty or `{}` cancels the running ask; `{ askId }` cancels it only if that is the running ask. Response `{ cancelled: true, askId }` or `{ cancelled: false }` (idle or other id). The cancelled stream ends with an `error` event `{ code: "CANCELLED" }`.

### Index jobs

Indexing runs as a background job: the API spawns `node src/cli.js index <repoPath> <tag> --chunker <ast|naive>` as a child process (no shell) and parses its output into stages. One job runs at a time (the embedding step and Supabase's free tier are the bottleneck), and index embedding shares Ollama's CPU with any running ask.

Re-indexing **deletes the tag's rows first**, so the tag is empty or partial while the job runs; asks on it are refused (`409 TAG_INDEXING`) and a cancelled or failed job leaves the registry state `partial`.

#### `POST /index-jobs`

Body `{ repoPath, name, chunker?: "ast"|"naive", replace? }`. The tag is derived: `name` for `ast` (default), `name-naive` for `naive`; names ending in `-naive` are rejected (`400 BAD_NAME`). The API never indexes a tag it was not told about. Returns `202 { job }` immediately.

Refusals: `400 BAD_NAME` / `BAD_REQUEST` / `BAD_REPO_PATH` (incl. `CORTEX_REPO_ROOTS`), `400 CONFIRM_MISMATCH` (`replace` is not the derived tag), `409 PROTECTED_TAG` (the evaluation index `dataset.repo` and its `-naive` twin may only be re-indexed from the CLI), `409 JOB_RUNNING`, `409 ORPHAN_JOB` (an index process from a previous server run is still alive; `details.pid`), `409 TAG_IN_USE` (a question is being answered on that tag), `409 TAG_EXISTS` (a registry entry or rows exist; `details: { tag, chunks, graphRows }`) unless `replace` equals the tag.

Job: `{ id, tag, name, chunker, repoPath, status ("running"|"succeeded"|"failed"|"cancelled"), stage, stats: { files, chunks, graphRows }, startedAt, endedAt, exitCode, stderrTail (last 20 lines), logTail, warnings }`. Stages: `starting`, `scanning`, `embedding`, `chunks-stored`, `graph-stored` or `done-naive`, `done`. Progress is stage-based only (no percentage). All lines are scrubbed of URLs and secrets.

#### `GET /index-jobs`, `GET /index-jobs/:id`

`{ jobs: [...] }` (newest first; the last 20 are kept in memory) and `{ job }`. `404 NOT_FOUND` for an unknown id.

#### `GET /index-jobs/:id/events`

Server-Sent Events: `progress` (a job snapshot; the first event replays the current state, so a late subscriber sees it), `log` (`{ stream, line }`), and `end` (the final snapshot, then the stream closes). Reconnecting is harmless (it only re-subscribes).

#### `DELETE /index-jobs/:id`

Cancels a running job (`SIGTERM` to the child): `200 { job, warnings: ["PARTIAL_TAG"] }`. The tag is marked `partial` because its rows may be half written. A finished job is `409 JOB_NOT_RUNNING`.

#### Server restarts

The child's PID is stored in the registry. On boot a live PID keeps the tag `indexing` with an `ORPHAN_JOB` warning and refuses new jobs and asks on it until that process is stopped and the API restarted; a dead PID marks the tag `partial`. A clean shutdown (`SIGINT`/`SIGTERM`) kills the child first.

### Eval data (read-only, for the Lab tab)

Nothing here runs an eval or generates answers. Ids must equal a file name from the data directory listing (`404 NOT_FOUND` otherwise, so `../x` is just "not found").

| Endpoint | Response |
| --- | --- |
| `GET /eval/runs` | `{ runs: [{ id, createdAt, repo, status, ks, configs }] }`, newest first |
| `GET /eval/runs/:id` | `{ meta, summary, perQuestion }`. `summary[k].overall[config]` and `summary[k].byType[type][config]` are `{ n, hit, recall, precision, mrr }`; `perQuestion[k][config]` are the saved rows `{ id, type, retrieved, expected, hit, recall, precision, rr }` |
| `GET /eval/dataset` | `{ status, repo, questions: [{ id, type, question, expectedFiles, evidence }] }` |
| `GET /eval/answers` | `{ answerSets: [{ id, repo, promptVersion, model, count }] }` |
| `GET /eval/answers/:id` | `{ meta, answers: [{ ...saved answer, citationCheck }] }`; `citationCheck` is `null` with `reason: "REPO_NOT_FOUND"` when the dataset's `sourceRepoPath` is missing |
| `GET /eval/review` | `{ text }` (the manual review markdown) |

## Running the server

`npm run api` (node `src/api/server.js`). Environment (all optional): `CORTEX_API_PORT` (default 3030), `CORTEX_ALLOWED_ORIGINS` (comma-separated extra origins; the API's own origins are always allowed), `CORTEX_REPO_ROOTS` (comma-separated allow-list for repo folders; when unset the server logs once that any existing absolute directory can be indexed or attached), `CORTEX_DATA_DIR` (registry location, default `.cortex/`). It needs `.env` with the Supabase URL and service key (read server-side only) and a running Ollama (`OLLAMA_BASE_URL` or `http://127.0.0.1:11434`). `SIGINT`/`SIGTERM` kills a running index child before the server closes.

## Known limitations

- The graph is name-based: same-named functions in different files are conflated (`ambiguous`). Importers are found by resolving import specifiers to files, which is stricter than the retriever's basename matching, so the two can disagree.
- The hybrid context is untruncated (the model sees every fused document, unlike the eval, which cuts to k).
- One question is answered at a time. An index job and a question share Ollama's CPU, so both slow down.
- `loadRepo` walks the tree synchronously; file lists are cached for 30 s per root.
- Cancelling an ask aborts the HTTP request to Ollama immediately, but the llama.cpp runner finishes the prompt-evaluation batch it is on before it goes idle; on a slow CPU that can take about a minute (measured in the Step 10 smoke). It does not continue to generation.
- Tags indexed from the CLI outside the tag rules are not reachable through `:tag` routes.
- `stale` is `null` for tags attached with `POST /repos` (their index time is unknown).
