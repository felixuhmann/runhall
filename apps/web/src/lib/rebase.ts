/** What someone typed over `seen`, for a newer version. What they left alone follows that. */
export function rebase<Values extends object>(typed: Values, seen: Values, now: Values): Values {
  const next = { ...now };
  for (const key in now) {
    if (typed[key] !== seen[key]) {
      next[key] = typed[key];
    }
  }
  return next;
}
