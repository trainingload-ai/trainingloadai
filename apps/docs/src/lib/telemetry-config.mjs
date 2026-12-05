function clean(value) {
  return typeof value === "string" ? value.trim() : "";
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
  return clean(environment.NEXT_PUBLIC_SELF_HOST_MODE).length > 0;
}

/** @param {DocsTelemetryEnvironment} [environment] */
export function isDocsTelemetryEnabled(environment = currentEnvironment()) {
  return (
    !isSelfHostedDocs(environment) ||
    clean(environment.NEXT_PUBLIC_TELEMETRY_ENABLED).toLowerCase() === "true"
  );
}
