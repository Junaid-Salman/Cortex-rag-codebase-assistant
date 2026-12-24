import { useHashRoute } from "./lib/useHashRoute.js";
import AskProvider from "./state/AskProvider.jsx";
import JobsProvider from "./state/JobsProvider.jsx";
import HealthProvider from "./state/HealthProvider.jsx";
import ReposProvider from "./state/ReposProvider.jsx";

/**
 * Every provider sits above the routed screens. AskProvider owns the ask stream, so switching Repos <-> Ask never
 * unmounts it (that would close the connection and cancel a minutes-long answer).
 * @param {{ children: import("react").ReactNode }} props
 */
export default function AppProviders({ children }) {
  const [route] = useHashRoute();
  return (
    <AskProvider>
      <HealthProvider>
        <ReposProvider pollWhileVisible={route === "repos"}>
          <JobsProvider>{children}</JobsProvider>
        </ReposProvider>
      </HealthProvider>
    </AskProvider>
  );
}
