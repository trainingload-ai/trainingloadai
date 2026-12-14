"use client";

import { productScreenshotUrl } from "@/lib/product-screenshot-url.mjs";
import { ArrowUpRight } from "lucide-react";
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
  const previewRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (loadDemo) return;
    const preview = previewRef.current;
    if (!preview) return;

    let visible = false;
    let idle: number | undefined;
    let fallback: number | undefined;
    const cancelPending = () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (fallback !== undefined) window.clearTimeout(fallback);
      idle = undefined;
      fallback = undefined;
    };
    const schedule = () => {
      cancelPending();
      if (!visible || document.readyState !== "complete") return;

      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(() => setLoadDemo(true), {
          timeout: 1500,
        });
      } else {
        fallback = window.setTimeout(() => setLoadDemo(true), 100);
      }
    };

    window.addEventListener("load", schedule);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    observer.observe(preview);
    return () => {
      observer.disconnect();
      window.removeEventListener("load", schedule);
      cancelPending();
    };
  }, [loadDemo]);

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

  return (
    <section
      aria-label={copy.title}
      className="overflow-hidden rounded-feature border border-border/80 bg-neutral-950 shadow-[0_32px_90px_-54px_rgba(25,27,24,0.62)] dark:shadow-black/75"
    >
      <ProductBrowserChrome
        address={demoOrigin.replace(/^https?:\/\//, "")}
        center={
          <TrackedLink
            href={demoUrl}
            target="_blank"
            rel="noopener noreferrer"
            eventName="home_public_demo_click"
            eventProperties={{ placement: "preview_chrome", lang }}
            aria-label={`${copy.open}: ${demoOrigin.replace(/^https?:\/\//, "")}`}
            className="block truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
          >
            {demoOrigin.replace(/^https?:\/\//, "")}
          </TrackedLink>
        }
      />

      <div
        ref={previewRef}
        className="relative h-[620px] overflow-hidden bg-neutral-100 dark:bg-neutral-950 sm:h-[680px] lg:h-[720px]"
      >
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
            <div className="absolute inset-0 flex items-center justify-center bg-neutral-950/20 p-4 text-foreground backdrop-blur-md dark:bg-black/55 sm:p-6">
              <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-overlay border border-border/80 bg-card/[0.94] p-5 text-center shadow-[0_24px_80px_-32px_rgba(25,27,24,0.58)] backdrop-blur-xl dark:bg-card/[0.9] dark:shadow-black/60 sm:p-6">
                <p className="text-sm leading-6 text-muted-foreground">
                  {copy.fallback}
                </p>
                <TrackedLink
                  href={demoUrl}
                  eventName="home_public_demo_click"
                  eventProperties={{ placement: "preview_fallback", lang }}
                  className="inline-flex min-h-10 w-fit items-center justify-center gap-1.5 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card active:translate-y-px"
                >
                  {copy.open}
                  <ArrowUpRight className="size-4" aria-hidden="true" />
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
