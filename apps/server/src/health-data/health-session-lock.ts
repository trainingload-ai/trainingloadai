/** SLEEP and NAP share one association/correction lock, including family rebuilds. */
export function healthSessionLockKey(userId: string, sessionType: string) {
  const family =
    sessionType === 'SLEEP' || sessionType === 'NAP' ? 'SLEEP' : sessionType;
  return `health-session|${userId}|${family}`;
}
