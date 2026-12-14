"use client";

/* eslint-disable @next/next/no-img-element */

import { getImageProps } from "next/image";
import { ThemedImage, imageSetFromSrcSet } from "@/components/ThemedImage";
import { ProductBrowserWindow } from "@/components/ProductBrowserChrome";
import type { DocsScreenshotMedia } from "@/lib/docs-screenshot";
import { cn } from "@/lib/utils";
import styles from "./DocsScreenshot.module.css";

type FetchPriority = "high" | "low" | "auto";

function ScreenshotImage({
  media,
  alt,
  preload = false,
  fetchPriority,
  renderWidth,
}: {
  media: DocsScreenshotMedia;
  alt: string;
  preload?: boolean;
  fetchPriority?: FetchPriority;
  renderWidth: number;
}) {
  // Never combine fetchpriority="high" with lazy loading.
  const isCritical = preload || fetchPriority === "high";
  const resolvedFetchPriority =
    fetchPriority === "high" || fetchPriority === "low"
      ? fetchPriority
      : preload
        ? "high"
        : undefined;

  if (!media.darkImageSrc) {
    return (
      <img
        src={media.imageSrc}
        alt={alt}
        width={media.width}
        height={media.height}
        loading={isCritical ? "eager" : "lazy"}
        fetchPriority={resolvedFetchPriority}
        decoding="async"
        className="block h-auto w-full"
      />
    );
  }

  const imageProps = (src: string) =>
    getImageProps({
      src,
      alt,
      width: renderWidth,
      height: Math.round((renderWidth * media.height) / media.width),
    }).props;
  const light = imageProps(media.imageSrc);
  const dark = imageProps(media.darkImageSrc);
  return (
    <ThemedImage
      light={imageSetFromSrcSet(light.srcSet!)}
      dark={imageSetFromSrcSet(dark.srcSet!)}
      alt={alt}
      width={media.width}
      height={media.height}
      eager={isCritical}
      fetchPriority={resolvedFetchPriority}
      preload={
        isCritical ? { light: light.srcSet!, dark: dark.srcSet! } : undefined
      }
      className="w-full"
    />
  );
}

/** Shared presentation only; the surrounding guide or card owns navigation. */
export function DocsScreenshotVisual({
  desktop,
  mobile,
  address,
  imageAlt,
  webLabel,
  mobileLabel,
  preload = false,
  fetchPriority,
  imageWidth = 768,
}: {
  desktop?: DocsScreenshotMedia;
  mobile?: DocsScreenshotMedia;
  address: string;
  imageAlt: string;
  webLabel: string;
  mobileLabel: string;
  preload?: boolean;
  fetchPriority?: FetchPriority;
  imageWidth?: number;
}) {
  const paired = Boolean(desktop && mobile);
  return (
    <div
      className={cn(styles.composition, paired && styles.paired)}
      data-docs-screenshot-visual
      data-docs-paired={paired || undefined}
    >
      {desktop ? (
        <ProductBrowserWindow
          address={address}
          className={styles.browser}
          chromeClassName={styles.chrome}
        >
          <ScreenshotImage
            media={desktop}
            alt={`${imageAlt} — ${webLabel}`}
            preload={preload}
            fetchPriority={fetchPriority}
            renderWidth={imageWidth}
          />
        </ProductBrowserWindow>
      ) : null}
      {mobile ? (
        <div className={styles.phone}>
          <ScreenshotImage
            media={mobile}
            alt={`${imageAlt} — ${mobileLabel}`}
            preload={!desktop ? preload : false}
            fetchPriority={!desktop ? fetchPriority : undefined}
            renderWidth={384}
          />
        </div>
      ) : null}
    </div>
  );
}
