"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

type FetchPriority = "high" | "low" | "auto";

/** Runs during HTML parse so the single active theme/viewport asset preloads without an extra script RTT. */
export const THEME_IMAGE_PRELOAD_INLINE_SCRIPT =
  '(()=>{const s=document.currentScript;if(!s)return;let t;try{t=localStorage.getItem("theme")}catch{}const d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches),m=matchMedia("(max-width: 639px)").matches,u=s.dataset[(m?"mobile":"desktop")+(d?"Dark":"Light")];if(!u)return;const l=document.createElement("link");l.rel="preload";l.as="image";const p=s.dataset.fetchPriority||"high";if(p==="high"||p==="low")l.fetchPriority=p;l.imageSrcset=u;const z=s.dataset[(m?"mobile":"desktop")+"Sizes"];if(z)l.imageSizes=z;l.href=u.split(",")[0].trim().split(/\\s+/)[0];document.head.append(l)})();';

/** Converts width-descriptor srcSets into bounded 1x/2x candidates valid in CSS image-set(). */
export function densitySrcSetFromSrcSet(
  srcSet: string,
  targetWidth?: number,
  maxWidth = 2048,
) {
  const candidates = srcSet
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [url, descriptor = "1x"] = entry.split(/\s+/);
      return { url, descriptor };
    });

  const widthCandidates = candidates
    .map((candidate) => {
      const match = /^(\d+)w$/.exec(candidate.descriptor);
      return match ? { url: candidate.url, width: Number(match[1]) } : null;
    })
    .filter(
      (candidate): candidate is { url: string; width: number } =>
        candidate !== null,
    )
    .sort((a, b) => a.width - b.width);

  if (widthCandidates.length === 0) {
    return srcSet;
  }

  const bounded = widthCandidates.filter(
    (candidate) => candidate.width <= maxWidth,
  );
  const pool = bounded.length > 0 ? bounded : widthCandidates;
  const baseWidth = targetWidth ?? pool[0].width;
  const pick = (desired: number) =>
    pool.find((candidate) => candidate.width >= desired) ??
    pool[pool.length - 1];

  const oneX = pick(baseWidth);
  const twoX = pick(Math.min(baseWidth * 2, maxWidth));

  if (oneX.url === twoX.url) {
    return `${oneX.url} 1x`;
  }
  return `${oneX.url} 1x, ${twoX.url} 2x`;
}

export function imageSetFromSrcSet(
  srcSet: string,
  targetWidth?: number,
  maxWidth?: number,
) {
  const densitySrcSet = densitySrcSetFromSrcSet(srcSet, targetWidth, maxWidth);
  return `image-set(${densitySrcSet
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((candidate) => {
      const [url, resolution = "1x"] = candidate.split(/\s+/);
      return `url("${url}") ${resolution}`;
    })
    .join(", ")})`;
}

type ImageStyles = CSSProperties & {
  "--image-light": string;
  "--image-dark": string;
  "--image-mobile-light"?: string;
  "--image-mobile-dark"?: string;
};

/** CSS chooses one resource before hydration, including a persisted theme override. */
export function ThemedImage({
  light,
  dark = light,
  mobileLight,
  mobileDark = mobileLight,
  alt,
  width,
  height,
  eager = false,
  fetchPriority,
  preload,
  className,
}: {
  light: string;
  dark?: string;
  mobileLight?: string;
  mobileDark?: string;
  alt: string;
  width: number;
  height: number;
  eager?: boolean;
  fetchPriority?: FetchPriority;
  preload?: {
    light: string;
    dark?: string;
    mobileLight?: string;
    mobileDark?: string;
    sizes?: string;
    mobileSizes?: string;
  };
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (eager || !ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNearViewport(true);
        observer.disconnect();
      },
      { rootMargin: "1250px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [eager]);
  const style: ImageStyles = {
    aspectRatio: `${width} / ${height}`,
    "--image-light": light,
    "--image-dark": dark,
    "--image-mobile-light": mobileLight ?? light,
    "--image-mobile-dark": mobileDark ?? dark,
  };
  return (
    <>
      {eager && preload ? (
        <script
          data-desktop-light={preload.light}
          data-desktop-dark={preload.dark ?? preload.light}
          data-mobile-light={preload.mobileLight ?? preload.light}
          data-mobile-dark={preload.mobileDark ?? preload.dark ?? preload.light}
          data-desktop-sizes={preload.sizes}
          data-mobile-sizes={preload.mobileSizes}
          data-fetch-priority={
            fetchPriority === "low" || fetchPriority === "auto"
              ? fetchPriority
              : "high"
          }
          dangerouslySetInnerHTML={{
            __html: THEME_IMAGE_PRELOAD_INLINE_SCRIPT,
          }}
        />
      ) : null}
      <div
        ref={ref}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        data-themed-image
        data-image-ready={eager || nearViewport}
        className={cn("themed-image", className)}
        style={style}
      />
      {!eager ? (
        <noscript>
          <style>{`.themed-image[data-image-ready="false"]{background-image:var(--selected-image)}`}</style>
        </noscript>
      ) : null}
    </>
  );
}
