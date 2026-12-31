import { useCallback, useEffect, useRef, useState } from "react";
import { cancelJob, getJob, jobEvents, listJobs, startJob as postJob } from "../api/endpoints.js";
import { isAbortError } from "../api/client.js";
import { clearTagCache } from "../lib/codeCache.js";
import { addIntent, claimIntent, dropIntent, loadIntents } from "../lib/twinIntents.js";
import { JobsContext } from "./jobsContext.js";
import { useRepos } from "./useRepos.js";

const RESUBSCRIBE_MS = [1000, 2000, 5000, 10000]; // then every 10 s, only while the last snapshot is "running"

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * Owns the index job stream so the Repos card, the job panel and the Ask "being indexed" bar share one subscription.
 *
 * - Subscribes to `GET /index-jobs/:id/events` (the first `progress` replays the current state, so a late subscriber
 *   sees it). A dropped stream is re-subscribed with backoff only while the last snapshot is `running`; after `end`
 *   never; on `404 NOT_FOUND` (jobs live in memory and are gone after an API restart) it stops and refreshes `/repos`.
 * - The text-split twin (Q29, W5, PR3) starts once, when its AST job ends `succeeded`, or on a later load if that job
 *   already succeeded; `claimIntent` persists the claim before the request, so a repeated `end` never repeats it.
 * @param {{ children: import("react").ReactNode }} props
 */
export default function JobsProvider({ children }) {
  const { refresh } = useRepos();
  const [job, setJob] = useState(null);
  const [note, setNote] = useState(null); // plain-words notice after cancel / restart
  const [twinConfirm, setTwinConfirm] = useState(null); // { tag, chunks, graphRows, intent } when the twin's tag exists
  const [twinError, setTwinError] = useState(null);

  const followRef = useRef(null); // { jobId, controller }
  const lastRef = useRef(null); // latest snapshot, readable from callbacks
  const mountedRef = useRef(true);
  const followJobRef = useRef(null); // `follow`, reachable from `runTwin` (which `follow` indirectly calls)
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  const update = useCallback((snapshot) => {
    lastRef.current = snapshot;
    if (mountedRef.current) setJob(snapshot);
  }, []);

  /** POST the text-split job for an intent that has already been claimed. */
  const runTwin = useCallback(
    async (intent, replace) => {
      try {
        const { job: twin } = await postJob({
          repoPath: intent.repoPath,
          name: intent.name,
          chunker: "naive",
          replace,
        });
        // Unmounted while the POST was pending: the job runs server-side and the next mount finds it via
        // GET /index-jobs, so do not open a subscription nobody tracks.
        if (!mountedRef.current) return;
        update(twin);
        followJobRef.current?.(twin.id);
      } catch (err) {
        if (!mountedRef.current) return;
        if (err?.code === "TAG_EXISTS") {
          setTwinConfirm({
            tag: err.details?.tag ?? `${intent.name}-naive`,
            chunks: err.details?.chunks,
            graphRows: err.details?.graphRows,
            intent,
          });
        } else {
          setTwinError({ error: err, intent }); // the screen words it through getCopy (never the raw message)
        }
      }
    },
    [update],
  );

  /** Start the twin for a succeeded AST job, at most once per job (persisted claim). */
  const maybeStartTwin = useCallback(
    (astJob) => {
      if (astJob?.status !== "succeeded" || astJob.chunker === "naive") return;
      const intent = claimIntent(astJob.id);
      if (intent) void runTwin(intent);
    },
    [runTwin],
  );

  const onEnd = useCallback(
    (final) => {
      update(final);
      clearTagCache(final.tag); // its rows were rebuilt: cached files and function lists are out of date
      void refreshRef.current();
      if (final.status === "succeeded") maybeStartTwin(final);
      else if (final.chunker !== "naive") dropIntent(final.id); // a failed or cancelled AST job gets no twin
    },
    [maybeStartTwin, update],
  );

  /** Follow one job's events until `end`, re-subscribing on drops while it is still running. */
  const follow = useCallback(
    (jobId) => {
      followRef.current?.controller.abort();
      const controller = new AbortController();
      followRef.current = { jobId, controller };
      const { signal } = controller;

      (async () => {
        let attempt = 0;
        for (;;) {
          let ended = false;
          try {
            await jobEvents(jobId, {
              signal,
              onEvent: (event, data) => {
                if (signal.aborted) return;
                attempt = 0;
                if (event === "progress") update(data);
                else if (event === "log" && lastRef.current?.id === jobId && typeof data.line === "string") {
                  const prev = lastRef.current;
                  update({ ...prev, logTail: [...(prev.logTail ?? []), data.line].slice(-20) });
                } else if (event === "end") {
                  ended = true;
                  onEnd(data);
                }
              },
            });
          } catch (err) {
            if (isAbortError(err) || signal.aborted) return;
            if (err?.code === "NOT_FOUND") {
              // The API restarted and forgot the job: stop, and let /repos tell the truth about the tag.
              if (mountedRef.current)
                setNote("The API restarted, so this job's progress is gone. Check the repo's state below.");
              dropIntent(jobId);
              void refreshRef.current();
              return;
            }
            // Any other failure is a dropped connection: fall through to the re-subscribe rule.
          }
          if (ended || signal.aborted) return;
          if (lastRef.current?.status !== "running") return;
          await sleep(RESUBSCRIBE_MS[Math.min(attempt, RESUBSCRIBE_MS.length - 1)], signal);
          attempt += 1;
          if (signal.aborted) return;
        }
      })();
    },
    [onEnd, update],
  );

  useEffect(() => {
    followJobRef.current = follow;
  }, [follow]);

  // On load: pick up a running job, and finish any twin that was promised before a reload (PR3).
  useEffect(() => {
    mountedRef.current = true;
    let alive = true;
    listJobs()
      .then(({ jobs }) => {
        if (!alive) return;
        const running = (jobs ?? []).find((j) => j.status === "running");
        if (running) {
          update(running);
          follow(running.id);
        } else if (jobs?.[0]) {
          update(jobs[0]); // newest finished job: shows its outcome until dismissed
        }
      })
      .catch(() => {});
    for (const intent of loadIntents()) {
      if (intent.twinStarted) continue;
      getJob(intent.astJobId)
        .then(({ job: astJob }) => {
          if (!alive) return;
          if (astJob.status === "succeeded") maybeStartTwin(astJob);
          else if (astJob.status !== "running") dropIntent(intent.astJobId);
        })
        .catch((err) => {
          if (err?.code === "NOT_FOUND") {
            dropIntent(intent.astJobId);
            if (alive)
              setNote("An index job from before the API restarted is gone, so its text-split baseline was skipped.");
          }
        });
    }
    return () => {
      alive = false;
      mountedRef.current = false;
      followRef.current?.controller.abort();
    };
    // `update`, `follow` and `maybeStartTwin` are stable (their own dependencies are), so this runs once on load.
  }, [follow, maybeStartTwin, update]);

  /**
   * Start an index job. Rejects with the ApiError (TAG_EXISTS, JOB_RUNNING, ...) so the form can explain it.
   * `replace` is passed through only when the caller collected the typed confirmation.
   * @param {{ repoPath: string, name: string, chunker?: "ast" | "naive", replace?: string, twin?: boolean }} request
   */
  const startJob = useCallback(
    async ({ repoPath, name, chunker = "ast", replace, twin = false }) => {
      const { job: created } = await postJob({ repoPath, name, chunker, replace });
      setNote(null);
      setTwinError(null);
      update(created);
      if (twin && chunker === "ast") addIntent({ astJobId: created.id, name, repoPath });
      follow(created.id);
      return created;
    },
    [follow, update],
  );

  const cancel = useCallback(async () => {
    const current = lastRef.current;
    if (!current || current.status !== "running") return;
    const result = await cancelJob(current.id);
    // The stream will also deliver `end`; use the answer now so the card turns Partial at once.
    update(result.job);
    clearTagCache(current.tag); // half-written rows
    if (result.warnings?.includes("PARTIAL_TAG")) setNote("The last job was cancelled — re-index to finish it.");
    dropIntent(current.id);
    void refreshRef.current();
  }, [update]);

  /** Confirm re-creating the twin's existing tag (typed confirmation collected by the caller). */
  const confirmTwin = useCallback(() => {
    if (!twinConfirm) return;
    const { intent, tag } = twinConfirm;
    setTwinConfirm(null);
    void runTwin(intent, tag);
  }, [runTwin, twinConfirm]);

  const dismissTwinConfirm = useCallback(() => setTwinConfirm(null), []);

  /** Try the twin again by hand after an error (the claim is already spent, so this is an explicit user action). */
  const retryTwin = useCallback(() => {
    if (!twinError) return;
    const { intent } = twinError;
    setTwinError(null);
    void runTwin(intent);
  }, [runTwin, twinError]);

  const dismissJob = useCallback(() => {
    if (lastRef.current?.status === "running") return;
    lastRef.current = null;
    setJob(null);
    setNote(null);
  }, []);

  const value = {
    job,
    running: job?.status === "running",
    note,
    twinConfirm,
    twinError,
    startJob,
    cancel,
    dismissJob,
    confirmTwin,
    dismissTwinConfirm,
    retryTwin,
  };
  return <JobsContext.Provider value={value}>{children}</JobsContext.Provider>;
}
