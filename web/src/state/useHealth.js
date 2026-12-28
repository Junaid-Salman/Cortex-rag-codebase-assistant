import { useContext } from "react";
import { HealthContext } from "./healthContext.js";

/** Latest `/health` result: `status` is "loading" | "ok" | "unreachable"; `refresh()` probes again. */
export function useHealth() {
  const value = useContext(HealthContext);
  if (value === null) throw new Error("useHealth must be used inside <HealthProvider>");
  return value;
}
