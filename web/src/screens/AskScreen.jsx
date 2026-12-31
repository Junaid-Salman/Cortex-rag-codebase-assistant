import { useEffect, useRef, useState } from "react";
import AnsweredCard from "../components/AnsweredCard.jsx";
import CodeViewer from "../components/CodeViewer.jsx";
import FileList from "../components/FileList.jsx";
import GraphPanel from "../components/GraphPanel.jsx";
import Button from "../components/Button.jsx";
import Composer from "../components/Composer.jsx";
import { PlusIcon, RefreshIcon } from "../components/icons/index.js";
import Message from "../components/Message.jsx";
import StateCard from "../components/StateCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import Suggestions from "../components/Suggestions.jsx";
import UserBubble from "../components/UserBubble.jsx";
import { buildChips } from "../lib/citations.js";
import { jobSteps } from "../lib/jobStages.js";
import { parseAskParams, useHashRoute } from "../lib/useHashRoute.js";
import { useAsk } from "../state/useAsk.js";
import { useJobs } from "../state/useJobs.js";
import { useHealth } from "../state/useHealth.js";
import { useRepos } from "../state/useRepos.js";
import styles from "./AskScreen.module.css";
import { useGraphSuggestion } from "./useGraphSuggestion.js";

const STARTERS = [
  "What does this project do?",
  "Where does a request enter the app?",
  "Which files should I read first?",
];

/**
 * The Ask screen: chat column (history, the live answer, composer) plus the code viewer and graph panel columns.
 * Chips and source rows report a selection (`pick`), which drives both side columns.
 */
export default function AskScreen() {
  const { loaded, repos, readyRepos, selectedTag, selectedRepo, selectTag } = useRepos();
  const ask = useAsk();
  const { state } = ask;
  const health = useHealth();
  const jobs = useJobs();
  const [, navigate] = useHashRoute();

  const [draft, setDraft] = useState("");
  const [promptVersion, setPromptVersion] = useState("cited");
  // Hash parameters are read once on mount: `file=<path>` (the Lab's "Open in Ask") opens that file in the viewer and
  // `?files` (the Repos "Files" action) opens the viewer column as a file list.
  const [initial] = useState(() => parseAskParams(window.location.hash));
  // `fromLink` marks the file a link opened: it belongs to the link's tag and is hidden while another repo is selected.
  const [selection, setSelection] = useState(
    initial.file ? { file: initial.file, start: null, end: null, fromLink: true } : null,
  );
  const [symbolFocus, setSymbolFocus] = useState(null); // a function picked by name (viewer button or graph row)
  const [browsing, setBrowsing] = useState(initial.files);
  const [checked, setChecked] = useState(false);
  const inputRef = useRef(null);
  const endRef = useRef(null);

  // A link's `tag=` is selected once repos have loaded, only if that repo exists, is ready and no answer is running on
  // another tag (PR1). Otherwise the current repo stays and the note below says why.
  const linkApplied = useRef(false);
  useEffect(() => {
    if (linkApplied.current || !loaded || !initial.tag) return;
    linkApplied.current = true;
    const repo = repos.find((r) => r.tag === initial.tag);
    if (!repo || repo.state !== "ready" || selectedTag === initial.tag) return;
    if (ask.isAnswering && ask.state.tag !== initial.tag) return;
    selectTag(initial.tag);
  }, [loaded, repos, initial.tag, selectedTag, ask.isAnswering, ask.state.tag, selectTag]);

  const tag = selectedTag;
  const history = tag ? ask.historyFor(tag) : [];
  const live = state.tag === tag && state.status !== "idle" && state.status !== "done";
  const showStarters = Boolean(tag) && history.length === 0 && !live;
  const graphSuggestion = useGraphSuggestion(tag, showStarters);

  // Keep the newest message in view as the answer grows.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [history.length, state.status, state.answer.length]);

  if (!loaded) return <div className={styles.center} aria-busy="true" />;

  if (readyRepos.length === 0 || !tag) {
    return (
      <div className={styles.center}>
        <StateCard
          title="Point Cortex at a codebase"
          actions={
            <Button icon={<PlusIcon size={16} />} onClick={() => navigate("repos")}>
              Index your first repo
            </Button>
          }
        >
          Pick a folder on this computer. Cortex reads the code once, then answers questions about it — with the exact
          files and lines.
        </StateCard>
      </div>
    );
  }

  // The link's file is never shown against another repo; the reason (derived here, never stored) is told only when the
  // link's repo cannot be selected, not in the one render before the effect above selects it.
  const linkBlocked = Boolean(initial.tag) && selection?.fromLink === true && tag !== initial.tag;
  const linkRepo = repos.find((r) => r.tag === initial.tag);
  const linkNote = !linkBlocked
    ? null
    : !linkRepo
      ? `That link is for ${initial.tag}, which isn't registered here`
      : linkRepo.state !== "ready"
        ? `That link is for ${initial.tag}; Ask works once its index is ready`
        : ask.isAnswering && state.tag !== initial.tag
          ? `That link is for ${initial.tag}. Wait for the answer on ${tag} or stop it, then open the link again`
          : null;
  const viewSelection = linkBlocked ? null : selection;

  const pick = (next) => {
    setSelection(next);
    setSymbolFocus(null);
    setBrowsing(false);
  };
  const submit = (text = draft) => {
    ask.ask({ tag, question: text, promptVersion });
    setDraft("");
    setChecked(false); // a new ask: a later lost card starts with "Check again" again
  };
  const edit = () => {
    setDraft(state.question);
    ask.reset();
    inputRef.current?.focus();
  };
  const actions = {
    stop: ask.stop,
    askAgain: () => {
      const question = state.question;
      const version = state.promptVersion;
      ask.reset();
      setChecked(false);
      ask.ask({ tag, question, promptVersion: version });
    },
    retry: () => {
      const question = state.question;
      const version = state.promptVersion;
      ask.reset();
      setChecked(false);
      ask.ask({ tag, question, promptVersion: version });
    },
    edit,
    checkHealth: () => health.refresh(),
    waitForIdle: () => ask.waitForIdle({ tag, question: state.question, promptVersion: state.promptVersion }),
    cancelWait: ask.cancelWait,
    stopOther: (askId) => ask.stopOther(askId),
    checkAgain: () => ask.checkStatus().then(() => setChecked(true)),
  };

  const indexing =
    selectedRepo?.state === "indexing" || (state.status === "error" && state.error?.code === "TAG_INDEXING");
  // What the graph panel shows: a function picked by name, else the function around the opened lines, else the
  // function of the latest answer's first source.
  const latest = history.at(-1);
  const firstSource = latest ? buildChips({ citationCheck: latest.citationCheck, sources: latest.sources })[0] : null;
  const graphFocus =
    symbolFocus ??
    (viewSelection
      ? { file: viewSelection.file, line: viewSelection.start }
      : firstSource
        ? { file: firstSource.file, line: firstSource.start }
        : null);
  // A naive index has no graph; offer its AST twin when that tag exists and is ready.
  const twinTag = tag.endsWith("-naive") ? tag.slice(0, -"-naive".length) : null;
  const astTwin = twinTag && repos.some((r) => r.tag === twinTag && r.state === "ready") ? twinTag : null;
  // One polite announcement per outcome (never per token): the streaming card itself is aria-busy.
  const announcement =
    state.tag === tag
      ? ({
          done: "The answer is ready.",
          cancelled: "The answer was stopped.",
          error: "The answer failed.",
          busy: "Another question is being answered.",
          lost: "Lost contact with Cortex.",
        }[state.status] ?? "")
      : "";
  const suggestions = graphSuggestion ? [...STARTERS, graphSuggestion] : STARTERS;
  const busyElsewhere = ask.otherAsk && !ask.isAnswering && state.status === "idle";

  return (
    <div className={styles.screen}>
      <section className={styles.chat} aria-label="Conversation">
        <p className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </p>
        {linkNote ? <StatusBanner tone="warning" icon="alert" title={linkNote} /> : null}
        {history.length > 0 ? (
          <div className={styles.toolbar}>
            <Button variant="ghost" onClick={() => ask.clearHistory(tag)}>
              Clear chat
            </Button>
          </div>
        ) : null}
        <div className={styles.messages}>
          {showStarters ? <Suggestions tag={tag} suggestions={suggestions} onPick={setDraft} /> : null}
          {history.map((exchange) => (
            <div key={exchange.at} className={styles.exchange}>
              <UserBubble>{exchange.question}</UserBubble>
              <AnsweredCard exchange={exchange} onOpen={pick} onAttach={() => navigate("repos")} />
            </div>
          ))}
          {live ? (
            <div className={styles.exchange}>
              <UserBubble>{state.question}</UserBubble>
              <Message
                state={state}
                actions={actions}
                queued={ask.queued}
                otherAsk={ask.otherAsk}
                checked={checked}
                onOpen={pick}
              />
            </div>
          ) : null}
          <div ref={endRef} />
        </div>
        {busyElsewhere ? (
          <StatusBanner tone="warning" icon="clock" title="Another question is being answered">
            <p>Cortex answers one question at a time. You can ask as soon as it finishes.</p>
            <Button variant="secondary" icon={<RefreshIcon size={16} />} onClick={() => ask.checkStatus()}>
              Check again
            </Button>
          </StatusBanner>
        ) : null}
        {indexing ? (
          <StatusBanner tone="warning" icon="clock" title={`${tag} is being indexed — you can ask once it finishes`}>
            {jobs.running && jobs.job.tag === tag ? <p>{jobSteps(jobs.job).label}</p> : null}
          </StatusBanner>
        ) : (
          <Composer
            tag={tag}
            value={draft}
            onChange={setDraft}
            onSubmit={() => submit()}
            promptVersion={promptVersion}
            onPromptChange={setPromptVersion}
            busy={ask.isAnswering || Boolean(busyElsewhere)}
          />
        )}
      </section>
      <section className={styles.code} aria-label="Code viewer">
        {!viewSelection && browsing ? (
          <FileList tag={tag} onPick={pick} onAttach={() => navigate("repos")} />
        ) : (
          <CodeViewer
            tag={tag}
            selection={viewSelection}
            onSymbolSelect={(name) => setSymbolFocus({ symbol: name })}
            onAttach={() => navigate("repos")}
            onBrowse={() => setBrowsing(true)}
          />
        )}
      </section>
      <section className={styles.graph} aria-label="Graph panel">
        <GraphPanel
          tag={tag}
          focus={graphFocus}
          twin={astTwin}
          onOpen={pick}
          onSymbol={(name) => setSymbolFocus({ symbol: name })}
          onSwitch={selectTag}
        />
      </section>
    </div>
  );
}
