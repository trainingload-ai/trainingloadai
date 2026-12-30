const EXPLICIT_FALSE_ENV_VALUES = new Set(["false", "0", "no", "off"]);
const SELF_HOST_MODE_ENABLED_VALUES = new Set([
  "core-local",
  "connected",
  "extended",
  "true",
  "1",
  "yes",
  "on",
]);

/**
 * Mirrors server `isSelfHostModeValue`: accepts named self-host modes or
 * explicit truthy literals and explicitly rejects "false", "0", "off", "no",
 * and blank strings so cloud `.env` files never flip into self-host mode.
 */
export function isSelfHostModeValue(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || EXPLICIT_FALSE_ENV_VALUES.has(normalized)) return false;
  return SELF_HOST_MODE_ENABLED_VALUES.has(normalized);
}

/**
 * Keep the literal `process.env.NEXT_PUBLIC_SELF_HOST_MODE` reference so
 * Next.js statically inlines it in client bundles while still reading live
 * `process.env` in SSR, middleware, and unit tests.
 */
export function isSelfHostModeEnabled(
  raw: string | undefined = process.env.NEXT_PUBLIC_SELF_HOST_MODE,
): boolean {
  return isSelfHostModeValue(raw);
}
