import { useEffect, useRef, useState } from "react";
import { attachRepo, getRepo } from "../api/endpoints.js";
import { describeAttachError } from "../lib/errorCopy.js";
import Button from "./Button.jsx";
import CopyText from "./CopyText.jsx";
import Dialog from "./Dialog.jsx";
import Field from "./Field.jsx";
import StatusBanner from "./StatusBanner.jsx";
import TypedConfirm from "./TypedConfirm.jsx";
import styles from "./AttachDialog.module.css";

const counts = (r) =>
  [r.chunks, r.graphRows].every(Number.isFinite) ? `${r.chunks} chunks · ${r.graphRows} graph rows` : "";

/**
 * "Attach existing index": point an already-indexed tag (for example one built from the CLI) at its folder, so
 * citations can be checked and code opened. It writes only the local registry, never Supabase.
 * `replace` is sent only after the typed confirmation of an existing registration.
 * @param {{ initialTag?: string, onClose: () => void, onAttached: (entry: object) => void }} props
 */
export default function AttachDialog({ initialTag = "", onClose, onAttached }) {
  const [tag, setTag] = useState(initialTag);
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // { tag, text } from GET /repos/:tag
  const [problem, setProblem] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const aliveRef = useRef(true); // false once the dialog is gone: late promises must not set state
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const lookUp = () => {
    const wanted = tag.trim();
    if (!wanted) return;
    getRepo(wanted)
      .then((repo) => {
        if (aliveRef.current) setPreview({ tag: wanted, text: counts(repo) });
      })
      .catch((err) => {
        if (aliveRef.current) setPreview({ tag: wanted, text: "", error: describeAttachError(err).message });
      });
  };

  const send = async (replace) => {
    setBusy(true);
    setProblem(null);
    try {
      const entry = await attachRepo({ tag: tag.trim(), repoPath: folder.trim(), replace });
      onAttached(entry);
      aliveRef.current = false; // closing unmounts this dialog: nothing below may set state
      onClose();
    } catch (err) {
      if (!aliveRef.current) return;
      const described = describeAttachError(err);
      if (described.kind === "confirm" && replace === undefined) setConfirm(true);
      else setProblem({ ...described, missing: err?.details?.missing ?? [], checked: err?.details?.checked ?? null });
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (!tag.trim() || !folder.trim() || busy) return;
    void send(undefined);
  };

  const fieldError = (field) => (problem?.field === field ? problem.message : null);

  return (
    <>
      {confirm ? (
        <TypedConfirm
          title={`Replace the folder for “${tag.trim()}”?`}
          tag={tag.trim()}
          confirmLabel="Replace folder"
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            await send(tag.trim());
            if (aliveRef.current) setConfirm(false);
          }}
        >
          A folder is already registered for this tag. Attaching a new one replaces it; the index itself is untouched.
        </TypedConfirm>
      ) : (
        <Dialog title="Attach existing index" onClose={onClose}>
          <form className={styles.form} onSubmit={submit} noValidate>
            <Field
              label="Index tag"
              helper={preview?.tag === tag.trim() ? preview.text || undefined : "The name the index was built under."}
              error={preview?.tag === tag.trim() && preview.error ? preview.error : fieldError("tag")}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              onBlur={lookUp}
              autoComplete="off"
              spellCheck={false}
              data-autofocus=""
            />
            <Field
              label="Folder"
              helper="The absolute path that was passed to the index command."
              error={fieldError("folder")}
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="/home/you/work/billing-api"
              autoComplete="off"
              spellCheck={false}
            />
            {problem?.kind === "mismatch" ? (
              <StatusBanner tone="warning" icon="alert" title="These files weren't found in that folder">
                <ul className={styles.missing}>
                  {problem.missing.slice(0, 5).map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
                {problem.checked ? <p>Checked {problem.checked} files from the index.</p> : null}
              </StatusBanner>
            ) : null}
            {problem && problem.field === null && problem.kind !== "confirm" ? (
              <StatusBanner tone="danger" icon="alert" title={problem.message} role="alert">
                {problem.hint ? (
                  <p>
                    <CopyText text={problem.hint} />
                  </p>
                ) : null}
              </StatusBanner>
            ) : null}
            <div className={styles.actions}>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !tag.trim() || !folder.trim()}>
                Attach
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
