import ApiBanner from "./components/ApiBanner.jsx";
import Rail from "./components/Rail.jsx";
import TopBar from "./components/TopBar.jsx";
import { useHashRoute } from "./lib/useHashRoute.js";
import { useRepos } from "./state/useRepos.js";
import AskScreen from "./screens/AskScreen.jsx";
import ReposScreen from "./screens/ReposScreen.jsx";
import styles from "./Shell.module.css";

/**
 * Rail + top bar + the routed screen. The route is the URL hash (`#/repos`, `#/ask`); with no hash it is Ask when a
 * ready repo exists, else Repos. The Repos screen is a placeholder until Step 8.
 */
export default function Shell() {
  const [hashRoute] = useHashRoute();
  const { readyRepos } = useRepos();
  const route = hashRoute ?? (readyRepos.length > 0 ? "ask" : "repos");

  return (
    <div className={styles.shell}>
      <Rail route={route} />
      <div className={styles.column}>
        <ApiBanner />
        <TopBar route={route} />
        <main className={styles.main} data-route={route}>
          {route === "ask" ? <AskScreen /> : <ReposScreen />}
        </main>
      </div>
    </div>
  );
}
