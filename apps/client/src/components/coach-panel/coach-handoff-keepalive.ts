const EXPAND_KEEPALIVE_TTL_MS = 15_000;

const expandingSids = new Map<string, number>();

function pruneExpired(now: number) {
  for (const [sid, expiresAt] of expandingSids) {
    if (expiresAt <= now) {
      expandingSids.delete(sid);
    }
  }
}

/**
 * Marks a Coach session ID as handing off from the side panel to `/ai-coach`.
 * While active, unmounting the side panel runtime must not abort the in-flight
 * upstream turn so the full-page view can recover and finish the same run.
 */
export function markCoachSidExpandingToFullPage(
  sid: string | null | undefined,
  now = Date.now(),
) {
  const normalized = sid?.trim() ?? "";
  if (!normalized) return;
  pruneExpired(now);
  expandingSids.set(normalized, now + EXPAND_KEEPALIVE_TTL_MS);
}

export function consumeCoachSidExpandingKeepalive(
  sid: string | null | undefined,
  now = Date.now(),
): boolean {
  const normalized = sid?.trim() ?? "";
  if (!normalized) return false;
  pruneExpired(now);
  const expiresAt = expandingSids.get(normalized);
  if (expiresAt === undefined) return false;
  expandingSids.delete(normalized);
  return expiresAt > now;
}

export function clearCoachSidExpandingKeepalives() {
  expandingSids.clear();
}
