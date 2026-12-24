import Rail from "./components/Rail.jsx";
import TopBar from "./components/TopBar.jsx";
import { useHashRoute } from "./lib/useHashRoute.js";
import { useRepos } from "./state/useRepos.js";
import styles from "./Shell.module.css";

/**
 * Rail + top bar + the routed screen. The route is the URL hash (`#/repos`, `#/ask`); with no hash it is Ask when a
 * ready repo exists, else Repos. The screens themselves arrive in later steps; each route shows a placeholder.
 */
export default function Shell() {
  const [hashRoute] = useHashRoute();
  const { readyRepos } = useRepos();
  const route = hashRoute ?? (readyRepos.length > 0 ? "ask" : "repos");

  return (
    <div className={styles.shell}>
      <Rail route={route} />
      <div className={styles.column}>
        <TopBar route={route} />
        <main className={styles.main} data-route={route}>
          {route === "ask" ? <p>Ask screen</p> : <p>Repos screen</p>}
        </main>
      </div>
    </div>
  );
}
