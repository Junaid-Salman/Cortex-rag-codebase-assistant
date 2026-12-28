import { useContext } from "react";
import { ReposContext } from "./reposContext.js";

/** The repo list and the selected tag. Must be used under `ReposProvider`. */
export function useRepos() {
  const value = useContext(ReposContext);
  if (value === null) throw new Error("useRepos must be used inside <ReposProvider>");
  return value;
}
