// Scope consent to the project, and only share it on the three first-party hosts.
export function browserConsent(token: string) {
  const shared = [
    "trainingload.ai",
    "www.trainingload.ai",
    "app.trainingload.ai",
  ].includes(window.location.hostname);
  const key = "__ph_opt_in_out_" + token;
  const timeKey = key + "_out_at";
  const identityKey = key + "_identity_epoch";
  const cookie = (name: string) =>
    typeof document === "undefined"
      ? undefined
      : document.cookie
          .split(/;\s*/)
          .find((pair) => pair.startsWith(name + "="))
          ?.slice(name.length + 1);
  function epoch() {
    try {
      // The SDK's cookie migration prefers an existing grant over a local denial.
      // Migrate denial first, including changes by a tab running the old bundle.
      if (window.localStorage?.getItem(key) === "0") {
        if (cookie(key) !== "0") {
          if (!/^[-\w]+$/.test(token)) return null;
          const attrs =
            "; Path=/; SameSite=Lax; Max-Age=31536000" +
            (shared ? "; Domain=trainingload.ai; Secure" : "");
          document.cookie = key + "=0" + attrs;
          document.cookie = timeKey + "=" + Date.now() + attrs;
        }
        if (cookie(key) === "0") window.localStorage.removeItem(key);
        return null;
      }
      if (cookie(key) === "0") return null;
      return cookie(timeKey) ?? "";
    } catch {
      return null;
    }
  }
  let identityEpoch: string | null;
  try {
    identityEpoch = window.localStorage?.getItem(identityKey) ?? "";
  } catch {
    identityEpoch = null;
  }
  const stamps = new WeakMap<object, string>();
  function allowed(client: { has_opted_out_capturing(): boolean }) {
    const current = epoch();
    return current === null || client.has_opted_out_capturing?.()
      ? null
      : current;
  }
  // before_send runs at capture only. SDK 1.467 keeps the event object through
  // batching, 503 backoff and unload. Check it at both actual dispatch points.
  function guard<R extends { data?: unknown }, A extends unknown[]>(
    send: (request: R, ...rest: A) => void,
    client: { has_opted_out_capturing(): boolean },
  ) {
    return (request: R, ...rest: A) => {
      const current = allowed(client);
      if (current === null) return;
      const fresh = (item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        stamps.get(item) === current;
      // Avoid an async compression task getting between this check and fetch.
      const options = { ...request, preferSyncCompression: true };
      if (Array.isArray(request.data)) {
        const data = request.data.filter(fresh);
        if (data.length) send({ ...options, data }, ...rest);
      } else if (fresh(request.data)) send(options, ...rest);
    };
  }
  return {
    shared,
    // If cookie migration was blocked, do not let SDK initialization delete
    // the only remaining refusal or fall back to an in-memory grant.
    canInitialize() {
      return epoch() !== null || cookie(key) === "0";
    },
    epoch,
    guard,
    sync(
      client: {
        has_opted_out_capturing(): boolean;
        reset(resetDevice: boolean): void;
      },
      queued = epoch(),
    ) {
      const current = allowed(client);
      if (current === null || current !== queued) return false;
      // A different tab may have revoked and re-granted while this one slept.
      if (current !== identityEpoch) {
        client.reset(true);
        window.localStorage?.setItem(identityKey, current);
        identityEpoch = current;
      }
      return true;
    },
    stamp<T extends object>(
      client: { has_opted_out_capturing(): boolean },
      event: T,
    ) {
      const current = allowed(client);
      if (current === null || identityEpoch !== current) return null;
      stamps.set(event, current);
      return event;
    },
  };
}
