function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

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
 * Mirrors server/client `isSelfHostModeValue`: accepts recognized self-host
 * mode names or explicit truthy literals and rejects "false", "0", "off",
 * "no", blanks, and unknown values.
 *
 * @param {string | null | undefined} [raw]
 */
export function isSelfHostModeValue(raw) {
  const normalized = clean(raw).toLowerCase();
  if (!normalized || EXPLICIT_FALSE_ENV_VALUES.has(normalized)) return false;
  return SELF_HOST_MODE_ENABLED_VALUES.has(normalized);
}

/**
 * @typedef {object} DocsTelemetryEnvironment
 * @property {string} [NEXT_PUBLIC_SELF_HOST_MODE]
 * @property {string} [NEXT_PUBLIC_TELEMETRY_ENABLED]
 */

// Keep public keys as direct process.env references so Next.js can inline them
// into browser bundles. Dynamic process.env lookups are intentionally avoided.
/** @returns {DocsTelemetryEnvironment} */
function currentEnvironment() {
  return {
    NEXT_PUBLIC_SELF_HOST_MODE: process.env.NEXT_PUBLIC_SELF_HOST_MODE,
    NEXT_PUBLIC_TELEMETRY_ENABLED: process.env.NEXT_PUBLIC_TELEMETRY_ENABLED,
  };
}

/** @param {DocsTelemetryEnvironment} [environment] */
export function isSelfHostedDocs(environment = currentEnvironment()) {
  return isSelfHostModeValue(environment.NEXT_PUBLIC_SELF_HOST_MODE);
}

/** @param {DocsTelemetryEnvironment} [environment] */
export function isDocsTelemetryEnabled(environment = currentEnvironment()) {
  return (
    !isSelfHostedDocs(environment) ||
    clean(environment.NEXT_PUBLIC_TELEMETRY_ENABLED).toLowerCase() === "true"
  );
}
