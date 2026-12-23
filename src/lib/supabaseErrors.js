const TRANSIENT_RE = /PGRST303|JWT issued at future/i;

/** Message plus the nested `cause` chain (undici puts the real code on `cause`). */
export function fullText(err) {
  const parts = [];
  for (let e = err, i = 0; e && i < 4; e = e.cause, i++) {
    parts.push(e.message ?? String(e), e.code ?? "");
  }
  return parts.filter(Boolean).join(" ");
}

/** True for the transient Supabase rejection (clock skew, PGRST303) that is worth retrying. */
export function isTransientSupabaseError(err) {
  return TRANSIENT_RE.test(fullText(err ?? ""));
}
