import { useContext } from "react";
import { JobsContext } from "./jobsContext.js";

/** The current index job and its actions. Must be used under `JobsProvider`. */
export function useJobs() {
  const value = useContext(JobsContext);
  if (value === null) throw new Error("useJobs must be used inside <JobsProvider>");
  return value;
}
