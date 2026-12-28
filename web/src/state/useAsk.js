import { useContext } from "react";
import { AskContext } from "./askContext.js";

/** Access the ask state and actions. Must be used under `AskProvider`. */
export function useAsk() {
  const value = useContext(AskContext);
  if (value === null) throw new Error("useAsk must be used inside <AskProvider>");
  return value;
}
