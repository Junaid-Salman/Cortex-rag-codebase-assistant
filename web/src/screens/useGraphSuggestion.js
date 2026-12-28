import { useEffect, useState } from "react";
import { graphByFile, listFiles } from "../api/endpoints.js";

/**
 * One starter question built from the graph (Q23): "What calls <name>?", for the first function the index knows in
 * the first listed file. Needs a registered folder and graph rows; any failure just means no extra suggestion.
 * @param {string | null} tag
 * @param {boolean} enabled only looked up while the first-question card is showing
 * @returns {string | null}
 */
export function useGraphSuggestion(tag, enabled) {
  const [found, setFound] = useState({ tag: null, text: null });

  useEffect(() => {
    if (!tag || !enabled) return undefined;
    let alive = true;
    listFiles(tag)
      .then(async ({ files }) => {
        for (const file of (files ?? []).slice(0, 5)) {
          const { symbolsInFile } = await graphByFile(tag, file);
          const symbol = (symbolsInFile ?? []).find((s) => typeof s.name === "string" && s.name.length > 0);
          if (symbol) return `What calls ${symbol.name}?`;
        }
        return null;
      })
      .then((text) => {
        if (alive) setFound({ tag, text });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tag, enabled]);

  return found.tag === tag ? found.text : null;
}
