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
  const subdomain = shared && window.location.hostname !== "trainingload.ai";
  const hostAttrs =
    "; Path=/; SameSite=Lax; Max-Age=31536000" + (shared ? "; Secure" : "");
  const attrs = hostAttrs + (shared ? "; Domain=trainingload.ai" : "");
  const denied = (value: string | null | undefined) =>
    value === "0" || value === "false" || value === "no";
  function cookies(name: string) {
    return typeof document === "undefined"
      ? []
      : document.cookie
          .split(/;\s*/)
          .filter((pair) => pair.startsWith(name + "="))
          .map((pair) => pair.slice(name.length + 1));
  }
  function latestWithdrawal() {
    let latest = 0;
    for (const value of cookies(timeKey)) {
      const n = Number(value);
      if (/^\d+$/.test(value) && Number.isSafeInteger(n) && n > latest)
        latest = n;
    }
    return latest ? String(latest) : "";
  }

  // A root-path host cookie can precede the shared value in either order.
  // Establish a shared denial before removing any host-only copy. Never
  // expire the parent cookie or the sole visible refusal on a failed write.
  function shareDenial(legacy: boolean, previous: string) {
    if (!/^[-\w]+$/.test(token)) return false;
    document.cookie = key + "=0" + attrs;
    const duplicate = subdomain && cookies(key).length > 1;
    if (duplicate || legacy || !previous) {
      const marker = String(Math.max(Date.now(), Number(previous)));
      document.cookie = timeKey + "=" + marker + attrs;
      if (!cookies(timeKey).includes(marker)) return false;
    }
    if (duplicate) {
      document.cookie = key + "=0" + hostAttrs;
      const values = cookies(key);
      if (values.length !== 2 || !values.every(denied)) return false;
      document.cookie = key + "=; Path=/; Max-Age=0; Secure";
    }
    const saved = cookies(key);
    return saved.length > 0 && saved.every(denied);
  }

  let normalized: string | undefined;
  function decision() {
    try {
      const legacy = denied(window.localStorage?.getItem(key));
      const values = cookies(key);
      const current = latestWithdrawal();
      if (!legacy && !values.some(denied)) {
        normalized = undefined;
        return { epoch: current };
      }
      // SDK initialization otherwise migrates a local refusal behind an
      // existing grant. Keep the refusal intact if migration is blocked.
      if (legacy || values.length > 1 || normalized !== current) {
        if (!shareDenial(legacy, current)) return null;
        if (legacy) window.localStorage.removeItem(key);
        normalized = latestWithdrawal();
      }
      return { epoch: null };
    } catch {
      return null;
    }
  }
  function epoch() {
    return decision()?.epoch ?? null;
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
      return decision() !== null;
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
        identityEpoch = current;
        try {
          window.localStorage?.setItem(identityKey, current);
        } catch {
          // Only this identity marker is optional. Consent is re-read on every dispatch.
        }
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
