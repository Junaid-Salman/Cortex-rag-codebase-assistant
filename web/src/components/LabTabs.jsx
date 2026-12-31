import styles from "./LabTabs.module.css";

const TABS = [
  { view: "retrieval", label: "Retrieval", href: "#/lab/retrieval" },
  { view: "answers", label: "Answers", href: "#/lab/answers" },
  { view: "review", label: "Review notes", href: "#/lab/review" },
];

/**
 * The Lab's three views as links (not radios: each one is a URL, Q42). `answersHref` lets the Answers tab keep the
 * question the reader was on.
 * @param {{ view: "retrieval" | "answers" | "review", answersHref?: string }} props
 */
export default function LabTabs({ view, answersHref }) {
  return (
    <nav className={styles.tabs} aria-label="Lab views">
      {TABS.map((tab) => (
        <a
          key={tab.view}
          href={tab.view === "answers" && answersHref ? answersHref : tab.href}
          className={styles.tab}
          aria-current={view === tab.view ? "page" : undefined}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
