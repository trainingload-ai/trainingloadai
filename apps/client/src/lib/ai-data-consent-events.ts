export const AI_DATA_CONSENT_REQUIRED_CODE = "10015";

const AI_DATA_CONSENT_REQUIRED_EVENT = "trainingload:ai-data-consent-required";

export function isAiDataConsentRequiredCode(errorCode?: string) {
  if (!errorCode) return false;
  const trimmed = errorCode.trim();
  if (
    trimmed === AI_DATA_CONSENT_REQUIRED_CODE ||
    trimmed === "AI_DATA_CONSENT_REQUIRED"
  ) {
    return true;
  }
  if (trimmed.includes("AI_DATA_CONSENT_REQUIRED")) {
    return true;
  }
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        code?: number | string;
        errorCode?: string;
        error_code?: string;
        message?: string;
      };
      const candidate =
        parsed.errorCode ??
        parsed.error_code ??
        (typeof parsed.code === "number" || typeof parsed.code === "string"
          ? String(parsed.code)
          : undefined) ??
        parsed.message;
      return (
        candidate === AI_DATA_CONSENT_REQUIRED_CODE ||
        candidate === "AI_DATA_CONSENT_REQUIRED"
      );
    } catch {
      return false;
    }
  }
  return false;
}

export function notifyAiDataConsentRequired(errorCode?: string) {
  if (!isAiDataConsentRequiredCode(errorCode)) return false;
  if (typeof window === "undefined") return true;
  window.dispatchEvent(new Event(AI_DATA_CONSENT_REQUIRED_EVENT));
  return true;
}

export async function notifyAiDataConsentRequiredFromResponse(
  response: Response,
): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body = (await response.clone().json()) as {
      code?: number;
      errorCode?: string;
      error_code?: string;
      message?: string;
    };
    return notifyAiDataConsentRequired(
      body.errorCode ??
        body.error_code ??
        (typeof body.code === "number" ? String(body.code) : body.message),
    );
  } catch {
    // A non-JSON 403 cannot be identified as the consent-specific error.
    return false;
  }
}

export function subscribeToAiDataConsentRequired(listener: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(AI_DATA_CONSENT_REQUIRED_EVENT, listener);
  return () =>
    window.removeEventListener(AI_DATA_CONSENT_REQUIRED_EVENT, listener);
}
