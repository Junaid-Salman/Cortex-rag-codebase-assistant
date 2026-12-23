import { withRetry } from "../lib/withRetry.js";
import { isTransientSupabaseError } from "../lib/supabaseErrors.js";

/**
 * Read every `code_graph` row of a tag. Pages with `range()` because
 * Supabase caps a response at its "max rows" setting (1000 by default), which
 * can be smaller than `pageSize`, so a short page is not proof of the end:
 * stop only on an empty page. `.order("id")` (identity primary key) keeps
 * pages stable. `GraphRetriever` reads unpaginated (DI-5) and is not used here.
 *
 * @param {import("@supabase/supabase-js").SupabaseClient} client
 * @param {string} tag
 * @param {{ pageSize?: number, retry?: { attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<void> } }} [options]
 * @returns {Promise<object[]>}
 */
export async function loadGraphRows(client, tag, { pageSize = 1000, retry = {} } = {}) {
  const rows = [];
  let from = 0;
  for (;;) {
    const page = await withRetry(
      async () => {
        const { data, error } = await client
          .from("code_graph")
          .select("*")
          .eq("repo", tag)
          .order("id")
          .range(from, from + pageSize - 1);
        if (error) throw new Error(`failed to load graph rows: ${error.message}`);
        return data ?? [];
      },
      { delayMs: 2000, ...retry, shouldRetry: isTransientSupabaseError },
    );
    if (page.length === 0) return rows;
    rows.push(...page);
    from += page.length;
  }
}
