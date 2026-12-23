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
