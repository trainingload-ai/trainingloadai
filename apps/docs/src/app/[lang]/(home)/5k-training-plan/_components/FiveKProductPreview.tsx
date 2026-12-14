import { getTranslations } from "next-intl/server";
import { getImageProps } from "next/image";
import { ProductBrowserChrome } from "@/components/ProductBrowserChrome";
import { ThemedImage } from "@/components/ThemedImage";
import { publicDemoDestination } from "@/lib/public-demo-url";
import type { RunningPlanSlug } from "@/lib/running-plan-pages";
import { previewAsset } from "./plan-preview-assets";
import styles from "../five-k-training-plan.module.css";

const WEB_PLAN_SIZES = "(min-width: 900px) 680px, 92vw";
const MOBILE_PLAN_SIZES = "(min-width: 900px) 190px, 34vw";

/** Converts Next.js width-descriptor srcSets into bounded 1x/2x candidates for CSS image-set(). */
function boundedDensitySrcSet(
  srcSet: string,
  targetWidth: number,
  maxWidth: number,
) {
  const candidates = srcSet
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [url, descriptor = ""] = entry.split(/\s+/);
      const match = /^(\d+)w$/.exec(descriptor);
      return match ? { url, width: Number(match[1]) } : null;
    })
    .filter(
      (candidate): candidate is { url: string; width: number } =>
        candidate !== null,
    )
    .sort((a, b) => a.width - b.width);

  if (candidates.length === 0) return srcSet;

  const bounded = candidates.filter((candidate) => candidate.width <= maxWidth);
  const pool = bounded.length > 0 ? bounded : candidates;
  const pick = (desired: number) =>
    pool.find((candidate) => candidate.width >= desired) ??
    pool[pool.length - 1];
  const oneX = pick(targetWidth);
  const twoX = pick(Math.min(targetWidth * 2, maxWidth));

  return oneX.url === twoX.url
    ? `${oneX.url} 1x`
    : `${oneX.url} 1x, ${twoX.url} 2x`;
}

function cssImageSet(densitySrcSet: string) {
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

function optimizedPlanSrcSet(
  src: string,
  width: number,
  height: number,
  sizes: string,
) {
  return (
    getImageProps({
      src,
      alt: "",
      width,
      height,
      sizes,
    }).props.srcSet ?? ""
  );
}

function WebPlanImage({
  alt,
  lang,
  surface,
  planSlug,
  eager,
}: {
  alt: string;
  lang: string;
  surface: "web-plan" | "web-calendar";
  planSlug?: RunningPlanSlug;
  eager: boolean;
}) {
  const lightRaw = optimizedPlanSrcSet(
    previewAsset(surface, lang, planSlug),
    1440,
    960,
    WEB_PLAN_SIZES,
  );
  const darkRaw = optimizedPlanSrcSet(
    previewAsset(`${surface}-dark`, lang, planSlug),
    1440,
    960,
    WEB_PLAN_SIZES,
  );
  const light = boundedDensitySrcSet(lightRaw, 680, 1920);
  const dark = boundedDensitySrcSet(darkRaw, 680, 1920);
  const mobileLight = boundedDensitySrcSet(lightRaw, 360, 1080);
  const mobileDark = boundedDensitySrcSet(darkRaw, 360, 1080);

  return (
    <ThemedImage
      className={styles.actualWebImage}
      light={cssImageSet(light)}
      dark={cssImageSet(dark)}
      mobileLight={cssImageSet(mobileLight)}
      mobileDark={cssImageSet(mobileDark)}
      alt={alt}
      width={1440}
      height={960}
      eager={eager}
      fetchPriority={eager ? "high" : undefined}
      preload={
        eager ? { light, dark, mobileLight, mobileDark } : undefined
      }
    />
  );
}

function MobilePlanImage({
  alt,
  lang,
  surface,
  eager,
}: {
  alt: string;
  lang: string;
  surface: "mobile-plan" | "mobile-calendar";
  eager: boolean;
}) {
  const lightRaw = optimizedPlanSrcSet(
    previewAsset(surface, lang),
    1320,
    2868,
    MOBILE_PLAN_SIZES,
  );
  const darkRaw = optimizedPlanSrcSet(
    previewAsset(`${surface}-dark`, lang),
    1320,
    2868,
    MOBILE_PLAN_SIZES,
  );
  const light = boundedDensitySrcSet(lightRaw, 190, 640);
  const dark = boundedDensitySrcSet(darkRaw, 190, 640);
  const mobileLight = boundedDensitySrcSet(lightRaw, 150, 384);
  const mobileDark = boundedDensitySrcSet(darkRaw, 150, 384);

  return (
    <ThemedImage
      className={styles.actualMobileImage}
      light={cssImageSet(light)}
      dark={cssImageSet(dark)}
      mobileLight={cssImageSet(mobileLight)}
      mobileDark={cssImageSet(mobileDark)}
      alt={alt}
      width={1320}
      height={2868}
      eager={eager}
    />
  );
}

export async function FiveKProductPreview({
  lang,
  planSlug,
  distance,
  variant = "hero",
}: {
  lang: string;
  planSlug: RunningPlanSlug;
  distance: string;
  variant?: "hero" | "workflow";
}) {
  const t = await getTranslations({
    locale: lang,
    namespace: "runningPlanPages.productPreview",
  });
  const showPlan = planSlug !== "couch-to-5k-training-plan";
  const showMobilePlan =
    planSlug === "5k-training-plan" ||
    planSlug === "5k-training-plan-intermediate";
  const destination = publicDemoDestination(
    lang,
    showPlan ? "/plans" : "/calendar",
  );
  const workflow = variant === "workflow";

  const screens = (
    <>
      <div className={workflow ? styles.workflowWeb : styles.webDevice}>
        <ProductBrowserChrome
          address={destination.address}
          addressHref={destination.href}
          compact
        />
        <WebPlanImage
          alt={showPlan ? `${distance}: ${t("webAlt")}` : t("webCalendarAlt")}
          lang={lang}
          surface={showPlan ? "web-plan" : "web-calendar"}
          planSlug={showPlan ? planSlug : undefined}
          eager={!workflow}
        />
      </div>
      <div className={workflow ? styles.workflowPhone : styles.mobileDevice}>
        <MobilePlanImage
          alt={t(showMobilePlan ? "mobileAlt" : "mobileCalendarAlt")}
          lang={lang}
          surface={showMobilePlan ? "mobile-plan" : "mobile-calendar"}
          eager={!workflow}
        />
      </div>
    </>
  );

  return workflow ? (
    <figure className={styles.workflowPreview}>{screens}</figure>
  ) : (
    <figure className={styles.devicePreview}>
      <div className={styles.previewCanvas}>{screens}</div>
    </figure>
  );
}
