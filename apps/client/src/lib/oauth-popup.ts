import { buildThirdPartyOAuthReturnUrl } from "@/lib/third-party-oauth-result";

export const OAUTH_POPUP_MESSAGE_TYPE = "trainingload:oauth-popup-complete";
export const OAUTH_POPUP_BROADCAST_CHANNEL = "trainingload-oauth-popup";
export const OAUTH_POPUP_WINDOW_NAME = "trainingload-oauth-popup";

export type OAuthPopupCompletionMessage = {
  type: typeof OAUTH_POPUP_MESSAGE_TYPE;
  provider: string;
  status: "connected" | "error";
  reason?: string | null;
  description?: string | null;
  source?: string | null;
  eventId?: string;
};

const IN_APP_WEBVIEW_UA_RE =
  /\b(?:WebView|wv|MicroMessenger|FBAN|FBAV|Instagram)\b|Line\//i;

/**
 * Use a centered popup window on Desktop Web viewports (and non-coarse pointer
 * devices). PWA standalone/fullscreen shells, in-app WebViews, touch-only tablets
 * (including iPad landscape >= 1024px), and mobile browsers cleanly fall back to
 * same-tab OAuth redirects.
 */
export function shouldUseOAuthPopup(): boolean {
  if (typeof window === "undefined") return false;
  const match = (query: string) =>
    typeof window.matchMedia === "function" && window.matchMedia(query).matches;

  if (
    match("(display-mode: standalone)") ||
    match("(display-mode: fullscreen)") ||
    (typeof navigator !== "undefined" &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true)
  ) {
    return false;
  }

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.userAgent === "string" &&
    IN_APP_WEBVIEW_UA_RE.test(navigator.userAgent)
  ) {
    return false;
  }

  if (match("(hover: none) and (pointer: coarse)")) {
    return false;
  }

  if (match("(pointer: coarse)") && window.innerWidth < 1024) {
    return false;
  }
  return window.innerWidth >= 768;
}

/**
 * Builds the same-origin popup completion route URL (`/{locale}/oauth/popup-complete`).
 * Compatible with all backend same-origin `returnUrl` validators without needing
 * any third-party OAuth console redirect URI changes.
 */
export function buildOAuthPopupReturnUrl(
  locale: string,
  provider: string,
  options?: {
    source?: string;
    useBetterAuthProviderParam?: boolean;
  },
): string {
  const safeLocale = locale.trim() || "en";
  const source = options?.source ?? "onboarding";
  const path = `/${safeLocale}/oauth/popup-complete`;
  if (typeof window === "undefined") {
    return `${path}?provider=${encodeURIComponent(provider)}&source=${encodeURIComponent(source)}`;
  }
  const url = new URL(path, window.location.origin);
  url.searchParams.set("provider", provider);
  url.searchParams.set("source", source);
  if (options?.useBetterAuthProviderParam) {
    return buildThirdPartyOAuthReturnUrl(url.toString(), provider);
  }
  return url.toString();
}

/**
 * Synchronously opens a centered OAuth popup (`about:blank`) inside a user click
 * event handler so browser popup blockers do not block it while we await the
 * backend authorization URL. Returns `null` if blocked.
 */
export function openCenteredOAuthPopup(
  width = 600,
  height = 740,
): Window | null {
  if (typeof window === "undefined") return null;
  const screenLeft =
    typeof window.screenX === "number" ? window.screenX : window.screenLeft ?? 0;
  const screenTop =
    typeof window.screenY === "number" ? window.screenY : window.screenTop ?? 0;
  const outerWidth = window.outerWidth || window.innerWidth || width;
  const outerHeight = window.outerHeight || window.innerHeight || height;
  const left = Math.max(0, Math.round(screenLeft + (outerWidth - width) / 2));
  const top = Math.max(0, Math.round(screenTop + (outerHeight - height) / 2));
  const features = [
    "popup=yes",
    `width=${width}`,
    `height=${height}`,
    `left=${left}`,
    `top=${top}`,
    "resizable=yes",
    "scrollbars=yes",
  ].join(",");

  try {
    const popup = window.open("about:blank", OAUTH_POPUP_WINDOW_NAME, features);
    if (!popup || popup.closed) return null;
    popup.focus?.();
    return popup;
  } catch {
    return null;
  }
}

/**
 * Polls `popup.closed` so callers can reset loading state if the user closes
 * the popup manually without finishing OAuth.
 */
export function watchOAuthPopupClosed(
  popup: Window,
  onClosed: () => void,
  intervalMs = 400,
): () => void {
  if (typeof window === "undefined") return () => {};
  let stopped = false;
  const timer = window.setInterval(() => {
    if (stopped) return;
    try {
      if (popup.closed) {
        stopped = true;
        window.clearInterval(timer);
        onClosed();
      }
    } catch {
      // Cross-origin access errors shouldn't break polling; ignore.
    }
  }, intervalMs);

  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
  };
}

/**
 * Returns true when the current window is an OAuth popup opened by our app
 * (either via window name or an intact same-origin opener).
 */
export function isRunningInsideOAuthPopup(): boolean {
  if (typeof window === "undefined") return false;
  if (window.name === OAUTH_POPUP_WINDOW_NAME) return true;
  try {
    return Boolean(
      window.opener &&
        window.opener !== window &&
        window.opener.location?.origin === window.location.origin,
    );
  } catch {
    return false;
  }
}

/**
 * Notifies the parent window via BOTH `window.opener.postMessage` and
 * `BroadcastChannel` so completion still arrives even when a third-party
 * provider's COOP header severs `window.opener`.
 */
export function notifyOAuthPopupCompletion(
  payload: Omit<OAuthPopupCompletionMessage, "type">,
): void {
  if (typeof window === "undefined") return;
  const message: OAuthPopupCompletionMessage = {
    type: OAUTH_POPUP_MESSAGE_TYPE,
    eventId:
      payload.eventId ??
      `${payload.provider}:${payload.status}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    ...payload,
  };

  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, window.location.origin);
    }
  } catch {
    // Opener may be unavailable due to COOP; BroadcastChannel below delivers.
  }

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(OAUTH_POPUP_BROADCAST_CHANNEL);
      channel.postMessage(message);
      channel.close();
    } catch {
      // Ignore BroadcastChannel unavailability in restricted contexts.
    }
  }
}

function isOAuthPopupCompletionMessage(
  value: unknown,
): value is OAuthPopupCompletionMessage {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.type === OAUTH_POPUP_MESSAGE_TYPE &&
    typeof record.provider === "string" &&
    record.provider.length > 0 &&
    (record.status === "connected" || record.status === "error")
  );
}

/**
 * Subscribes to same-origin `postMessage` AND `BroadcastChannel` popup
 * completion notifications, deduplicating twin deliveries cleanly.
 */
export function subscribeOAuthPopupCompletion(
  handler: (message: OAuthPopupCompletionMessage) => void,
  options?: { expectedSource?: string | readonly string[] },
): () => void {
  if (typeof window === "undefined") return () => {};

  const seenEventIds = new Set<string>();
  const deliver = (data: unknown) => {
    if (!isOAuthPopupCompletionMessage(data)) return;
    if (options?.expectedSource !== undefined) {
      const expected = options.expectedSource;
      const matched =
        typeof expected === "string"
          ? data.source === expected
          : typeof data.source === "string" && expected.includes(data.source);
      if (!matched) {
        return;
      }
    }
    const dedupKey =
      data.eventId ??
      `${data.provider}:${data.status}:${data.reason ?? ""}:${data.source ?? ""}`;
    if (seenEventIds.has(dedupKey)) return;
    seenEventIds.add(dedupKey);
    handler(data);
  };

  const onWindowMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    deliver(event.data);
  };
  window.addEventListener("message", onWindowMessage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(OAUTH_POPUP_BROADCAST_CHANNEL);
      channel.onmessage = (event) => deliver(event.data);
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener("message", onWindowMessage);
    if (channel) {
      channel.onmessage = null;
      channel.close();
    }
  };
}
