import { isLocalAnalyticsHostname } from "@shared/product-analytics";
import { isSelfHostedDocs } from "./telemetry-config.mjs";

let initialization: Promise<void> | null = null;
let stoppedForDocument = false;
let navigationBoundaryInstalled = false;
const documentNavigations = new WeakSet<Event>();

export function isClarityDocumentNavigation(event: Event) {
  return documentNavigations.has(event);
}

function isPublicContentUrl(value: string) {
  try {
    const url = new URL(value, window.location.origin);
    if (url.search || url.hash) return false;
    const path = url.pathname.replace(
      /^\/(?:en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)(?=\/|$)/,
      "",
    );
    // Unknown routes stay excluded: interactive tools can encode health data
    // in SVG geometry, CSS, or share URLs that DOM text masking cannot scrub.
    return /^(?:\/?|\/(?:features|docs|blog|download)(?:\/.*)?|\/(?:pricing|tools|contact|privacy|terms-and-conditions|releases|alternatives)\/?)$/.test(
      path,
    );
  } catch {
    return false;
  }
}

export function stopClarityBeforeNavigation(url: string) {
  if (isPublicContentUrl(url)) return;
  stoppedForDocument = true;
  try {
    // The hosted recorder exposes stop through its command queue, including
    // when the remote script is still loading. Do not resume in this document.
    (window as Window & { clarity?: (command: "stop") => void }).clarity?.(
      "stop",
    );
  } catch {
    // Analytics must never block navigation.
  }
}

function installNavigationBoundary() {
  if (navigationBoundaryInstalled) return;
  navigationBoundaryInstalled = true;
  document.addEventListener(
    "click",
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (
        event.target as Element | null
      )?.closest?.<HTMLAnchorElement>("a[href]");
      if (
        !anchor ||
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      const destination = new URL(anchor.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        isPublicContentUrl(destination.href) ||
        (destination.pathname === window.location.pathname &&
          destination.search === window.location.search)
      )
        return;

      // A queued stop cannot prevent a still-loading remote tag from reading
      // its initial URL. Cross the recording boundary with a new document so
      // the old recorder never sees the tool's URL, DOM, or chart geometry.
      documentNavigations.add(event);
      event.preventDefault();
      stopClarityBeforeNavigation(destination.href);
      window.location.assign(destination.href);
    },
    true,
  );
}

export function initializeClarity() {
  const projectId = process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID?.trim();
  if (
    process.env.NODE_ENV !== "production" ||
    typeof window === "undefined" ||
    !projectId ||
    !/^[a-z0-9]+$/i.test(projectId) ||
    isSelfHostedDocs() ||
    (isLocalAnalyticsHostname(window.location.hostname) &&
      process.env.NEXT_PUBLIC_ANALYTICS_LOCAL_ENABLED?.toLowerCase() !==
        "true") ||
    window.navigator.doNotTrack === "1" ||
    (window.navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true ||
    stoppedForDocument
  ) {
    return Promise.resolve();
  }
  if (
    !isPublicContentUrl(window.location.href) ||
    (document.referrer && !isPublicContentUrl(document.referrer))
  ) {
    stoppedForDocument = true;
    return Promise.resolve();
  }
  if (initialization) return initialization;

  installNavigationBoundary();
  initialization = import("@microsoft/clarity")
    .then(({ default: clarity }) => {
      if (stoppedForDocument) return;
      // Apply masking before the remote recorder can observe page content.
      document.documentElement.setAttribute("data-clarity-mask", "true");
      clarity.init(projectId);
      // No cookie permission is inferred from visiting the website.
      clarity.consentV2({
        ad_Storage: "denied",
        analytics_Storage: "denied",
      });
      clarity.setTag("app", "docs");
    })
    .catch(() => {
      // Analytics must never block navigation or the other analytics sinks.
      initialization = null;
    });

  return initialization;
}
