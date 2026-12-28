import AppProviders from "./AppProviders.jsx";
import Shell from "./Shell.jsx";

/** The portal: providers (ask stream, health, repos) around the shell. */
export default function App() {
  return (
    <AppProviders>
      <Shell />
    </AppProviders>
  );
}
