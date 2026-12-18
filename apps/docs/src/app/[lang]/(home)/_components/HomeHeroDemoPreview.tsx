"use client";

import { productScreenshotUrl } from "@/lib/product-screenshot-url.mjs";
import { ArrowUpRight, LoaderCircle, Play } from "lucide-react";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getImageProps } from "next/image";

import {
  ThemedImage,
  densitySrcSetFromSrcSet,
  imageSetFromSrcSet,
} from "@/components/ThemedImage";
import { TrackedLink } from "@/components/TrackedLink";
import { ProductBrowserChrome } from "@/components/ProductBrowserChrome";
import {
  PUBLIC_DEMO_EMBED_CONTEXT_MESSAGE,
  PUBLIC_DEMO_FRAME_READY_MESSAGE,
} from "@shared/public-demo-policy";

export type HomeHeroDemoCopy = {
  fallback: string;
  open: string;
  title: string;
};

const READY_TIMEOUT_MS = 12_000;
const DESKTOP_HERO_SIZES =
  "(min-width: 1280px) 1152px, (min-width: 640px) 92vw, 390px";
const MOBILE_HERO_SIZES = "(max-width: 639px) 92vw, 390px";

function interactiveTriggerLabel(lang: string) {
  const normalized = lang.toLowerCase();
  if (normalized.startsWith("zh-hant")) return "互動體驗 Demo";
  if (normalized.startsWith("zh")) return "交互体验 Demo";
  if (normalized.startsWith("ja")) return "インタラクティブ Demo";
  if (normalized.startsWith("ko")) return "인터랙티브 Demo";
  return "Interactive Demo";
}

function loadingTriggerLabel(lang: string) {
  const normalized = lang.toLowerCase();
  if (normalized.startsWith("zh-hant")) return "載入 Demo…";
  if (normalized.startsWith("zh")) return "加载 Demo…";
  if (normalized.startsWith("ja")) return "Demo 読み込み中…";
  if (normalized.startsWith("ko")) return "Demo 불러오는 중…";
  return "Loading Demo…";
}

export function HomeHeroDemoPreview({
  copy,
  demoUrl,
  lang,
}: {
  copy: HomeHeroDemoCopy;
  demoUrl: string;
  lang: string;
}) {
  const [ready, setReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [loadDemo, setLoadDemo] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const { resolvedTheme } = useTheme();
  const demoOrigin = useMemo(() => new URL(demoUrl).origin, [demoUrl]);
  const previewLocale = ["en", "zh", "zh-hant", "ja"].includes(lang)
    ? lang
    : "en";

  const previewSlots = useMemo(() => {
    const buildSlot = (mobile: boolean, dark: boolean) => {
      const path = `/5k-training-plan/${mobile ? "mobile" : "web"}-home${dark ? "-dark" : ""}-v2-${previewLocale}.png`;
      const { srcSet = "" } = getImageProps({
        src: mobile ? path : productScreenshotUrl(path),
        alt: "",
        width: mobile ? 390 : 1152,
        height: mobile ? 2868 : 960,
        sizes: mobile ? MOBILE_HERO_SIZES : DESKTOP_HERO_SIZES,
        loading: "eager",
        fetchPriority: "high",
      }).props;
      // Keep CSS image-set() and preload srcSets bounded so 2x screens never fetch w=3840.
      const densitySrcSet = densitySrcSetFromSrcSet(
        srcSet,
        mobile ? 390 : 1152,
        mobile ? 1080 : 1920,
      );
      return {
        imageSet: imageSetFromSrcSet(densitySrcSet),
        preloadSrcSet: densitySrcSet,
      };
    };

    return {
      light: buildSlot(false, false),
      dark: buildSlot(false, true),
      mobileLight: buildSlot(true, false),
      mobileDark: buildSlot(true, true),
    };
  }, [previewLocale]);

  const sendEmbedContext = useCallback(() => {
    if (
      !iframeRef.current?.contentWindow ||
      (resolvedTheme !== "dark" && resolvedTheme !== "light")
    ) {
      return;
    }
    iframeRef.current.contentWindow.postMessage(
      {
        type: PUBLIC_DEMO_EMBED_CONTEXT_MESSAGE,
        locale: lang,
        theme: resolvedTheme,
        version: 1,
      },
      demoOrigin,
    );
  }, [demoOrigin, lang, resolvedTheme]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      if (
        event.origin !== demoOrigin ||
        event.source !== iframeRef.current?.contentWindow ||
        typeof event.data !== "object"
      ) {
        return;
      }
      if (
        (event.data as { type?: unknown }).type !==
        PUBLIC_DEMO_FRAME_READY_MESSAGE
      ) {
        return;
      }
      setReady(true);
      setTimedOut(false);
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [demoOrigin]);

  useEffect(() => {
    if (ready) sendEmbedContext();
  }, [ready, sendEmbedContext]);

  useEffect(() => {
    if (!loadDemo || ready) return;
    const timeout = window.setTimeout(
      () => setTimedOut(true),
      READY_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [loadDemo, ready]);

  const triggerInteractiveDemo = () => {
    setTimedOut(false);
    setLoadDemo(true);
  };

  return (
    <section
      aria-label={copy.title}
      className="overflow-hidden rounded-feature border-0 bg-surface shadow-[0_28px_80px_-48px_rgba(9,9,11,0.28)] dark:bg-[#141418] dark:shadow-[0_32px_90px_-48px_rgba(0,0,0,0.75)]"
    >
      <ProductBrowserChrome
        address={demoOrigin.replace(/^https?:\/\//, "")}
        className="border-b-0 bg-surface dark:bg-[#141418]"
        center={
          <TrackedLink
            href={demoUrl}
            target="_blank"
            rel="noopener noreferrer"
            eventName="home_public_demo_click"
            eventProperties={{ placement: "preview_chrome", lang }}
            aria-label={`${copy.open}: ${demoOrigin.replace(/^https?:\/\//, "")}`}
            className="block truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {demoOrigin.replace(/^https?:\/\//, "")}
          </TrackedLink>
        }
        right={
          !ready ? (
            <button
              type="button"
              onClick={triggerInteractiveDemo}
              disabled={loadDemo && !timedOut}
              className="inline-flex h-7 items-center gap-1.5 rounded-badge bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground transition-opacity hover:opacity-88 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70"
            >
              {loadDemo && !timedOut ? (
                <LoaderCircle
                  className="size-3 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Play className="size-3 fill-current" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {loadDemo && !timedOut
                  ? loadingTriggerLabel(lang)
                  : interactiveTriggerLabel(lang)}
              </span>
            </button>
          ) : (
            <TrackedLink
              href={demoUrl}
              target="_blank"
              rel="noopener noreferrer"
              eventName="home_public_demo_click"
              eventProperties={{ placement: "preview_chrome_open", lang }}
              className="inline-flex h-7 items-center gap-1 rounded-badge bg-secondary px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="hidden sm:inline">{copy.open}</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </TrackedLink>
          )
        }
      />

      <div className="relative h-[540px] overflow-hidden bg-surface dark:bg-[#0D0D10] sm:h-[640px] lg:h-[700px]">
        {/* Crisp, unblurred real dual-theme client overview screenshot stays visible until live Demo is ready */}
        <div
          className={`absolute inset-0 transition-opacity duration-300 motion-reduce:transition-none ${ready ? "opacity-0" : "opacity-100"}`}
          aria-hidden={ready}
          inert={ready}
        >
          <ThemedImage
            light={previewSlots.light.imageSet}
            dark={previewSlots.dark.imageSet}
            mobileLight={previewSlots.mobileLight.imageSet}
            mobileDark={previewSlots.mobileDark.imageSet}
            alt=""
            width={1440}
            height={960}
            eager
            fetchPriority="high"
            preload={{
              light: previewSlots.light.preloadSrcSet,
              dark: previewSlots.dark.preloadSrcSet,
              mobileLight: previewSlots.mobileLight.preloadSrcSet,
              mobileDark: previewSlots.mobileDark.preloadSrcSet,
            }}
            className="absolute inset-0 h-full w-full"
          />

          {timedOut ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4 sm:bottom-5 sm:justify-end sm:px-5">
              <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-card bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-popover dark:bg-popover">
                <span>{copy.fallback}</span>
                <TrackedLink
                  href={demoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  eventName="home_public_demo_click"
                  eventProperties={{ placement: "preview_fallback", lang }}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-control bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-88 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {copy.open}
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </TrackedLink>
              </div>
            </div>
          ) : null}
        </div>

        {loadDemo ? (
          <iframe
            ref={iframeRef}
            src={demoUrl}
            title={copy.title}
            loading="eager"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
            tabIndex={ready ? 0 : -1}
            aria-hidden={!ready}
            className={`absolute inset-0 h-full w-full border-0 bg-background transition-opacity duration-300 motion-reduce:transition-none ${ready ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}
          />
        ) : null}
      </div>
    </section>
  );
}
