import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import { DocsScreenshotVisual } from "@/components/DocsScreenshotVisual";
import { buttonVariants } from "@/components/ui/button-variants";
import { productScreenshotUrl } from "@/lib/product-screenshot-url.mjs";
import type { DocsScreenshotMedia } from "@/lib/docs-screenshot";
import { withLocalePath } from "@/lib/locale-url";
import { cn } from "@/lib/utils";
import styles from "./endurance-hub.module.css";

/** Scheme A monochrome primary CTA matching /features (zero fluorescent green primary fill). */
export const hubPrimaryButtonClass = cn(
  buttonVariants({ variant: "default" }),
  "h-11 rounded-control px-5 text-sm font-medium shadow-[0_1px_2px_rgba(9,9,11,0.06)] dark:shadow-none",
);

/** Restrained monochrome secondary CTA matching /features. */
export const hubSecondaryButtonClass = cn(
  buttonVariants({ variant: "outline" }),
  "h-11 rounded-control px-5 text-sm font-medium shadow-[0_1px_2px_rgba(9,9,11,0.04)] dark:shadow-none",
);

export function TopographicContourBackdrop() {
  return (
    <div aria-hidden="true" className={styles.atmosphere}>
      <div className={styles.atmosphereGlow} />
      <svg
        viewBox="0 0 1440 420"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full text-foreground/[0.045]"
      >
        <g fill="none" stroke="currentColor" strokeWidth="1.25">
          <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
          <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
          <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
          <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
          <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
          <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
          <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
          <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
          <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
          <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
        </g>
      </svg>
    </div>
  );
}

export function EnduranceBreadcrumb({
  lang,
  ariaLabel,
  homeLabel,
  currentLabel,
}: {
  lang: string;
  ariaLabel: string;
  homeLabel: string;
  currentLabel: string;
}) {
  return (
    <nav
      aria-label={ariaLabel}
      className="mb-3 flex flex-wrap items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground sm:mb-4"
    >
      <Link
        href={withLocalePath(lang, "/")}
        className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {homeLabel}
      </Link>
      <ChevronRight aria-hidden="true" className="size-3.5 opacity-60" />
      <span aria-current="page" className="text-foreground">
        {currentLabel}
      </span>
    </nav>
  );
}

export function EnduranceFaqSection({
  headingId,
  eyebrow,
  title,
  subtitle,
  items,
  footer,
}: {
  headingId: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  items: ReadonlyArray<readonly [string, string]>;
  footer?: ReactNode;
}) {
  return (
    <section
      id="faq"
      data-hub-section="faq"
      aria-labelledby={headingId}
      className={cn(styles.sectionBlock, styles.shell)}
    >
      <div className="mx-auto max-w-3xl">
        <div className={styles.eyebrow}>{eyebrow}</div>
        <h2 id={headingId} className={styles.sectionTitle}>
          {title}
        </h2>
        <p className={styles.sectionCopy}>{subtitle}</p>

        <div className={cn(styles.faqList, "mt-10 md:mt-12")}>
          {items.map(([question, answer], index) => (
            <details
              key={question}
              className={styles.faqItem}
              open={index === 0}
            >
              <summary className={styles.faqSummary}>
                <span>{question}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={styles.faqChevron}
                />
              </summary>
              <p className={styles.faqAnswer}>{answer}</p>
            </details>
          ))}
        </div>

        {footer ? <div className="mt-8">{footer}</div> : null}
      </div>
    </section>
  );
}

export type LocalizedProductSurface = "coach" | "calendar" | "home" | "analysis";

export function buildLocalizedProductMedia(
  surface: LocalizedProductSurface,
  lang: string,
): { desktop: DocsScreenshotMedia; mobile: DocsScreenshotMedia } {
  const screenshotLocale = ["zh", "zh-hant", "ja"].includes(lang) ? lang : "en";
  return {
    desktop: {
      captureId: `hub-web-${surface}-${screenshotLocale}`,
      platform: "web",
      imageSrc: productScreenshotUrl(
        `/5k-training-plan/web-${surface}-v2-${screenshotLocale}.png`,
      ),
      darkImageSrc: productScreenshotUrl(
        `/5k-training-plan/web-${surface}-dark-v2-${screenshotLocale}.png`,
      ),
      width: 1440,
      height: 960,
    },
    mobile: {
      captureId: `hub-mobile-${surface}-${screenshotLocale}`,
      platform: "mobile",
      imageSrc: `/5k-training-plan/mobile-${surface}-v2-${screenshotLocale}.png`,
      darkImageSrc: `/5k-training-plan/mobile-${surface}-dark-v2-${screenshotLocale}.png`,
      width: 1320,
      height: 2868,
    },
  };
}

export function EnduranceProductShowcase({
  surface,
  lang,
  address,
  imageAlt,
  webLabel,
  mobileLabel,
  priority = false,
  paired = true,
  className,
}: {
  surface: LocalizedProductSurface;
  lang: string;
  address: string;
  imageAlt: string;
  webLabel: string;
  mobileLabel: string;
  priority?: boolean;
  paired?: boolean;
  className?: string;
}) {
  const { desktop, mobile } = buildLocalizedProductMedia(surface, lang);
  return (
    <div className={cn(styles.eagerStage, className)}>
      <DocsScreenshotVisual
        desktop={desktop}
        mobile={paired ? mobile : undefined}
        address={address}
        imageAlt={imageAlt}
        webLabel={webLabel}
        mobileLabel={mobileLabel}
        preload={priority}
        fetchPriority={priority ? "high" : undefined}
        imageWidth={960}
      />
    </div>
  );
}

/** Frameless atmospheric closing section with monochrome CTAs and centered dual-theme product stage. */
export function EnduranceClosingSection({
  eyebrow,
  title,
  subtitle,
  primaryHref,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
  surface,
  lang,
  address,
  imageAlt,
  webLabel,
  mobileLabel,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryHref: string;
  secondaryLabel: string;
  surface: LocalizedProductSurface;
  lang: string;
  address: string;
  imageAlt: string;
  webLabel: string;
  mobileLabel: string;
}) {
  return (
    <section
      data-hub-section="closing"
      className={styles.closingSection}
    >
      <div aria-hidden="true" className={styles.closingAtmosphere} />
      <div className={cn(styles.shell, "relative z-10 text-center")}>
        <div className={styles.eyebrow}>{eyebrow}</div>
        <h2 className={cn(styles.sectionTitle, "mx-auto max-w-3xl")}>
          {title}
        </h2>
        <p className={cn(styles.sectionCopy, "mx-auto")}>{subtitle}</p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href={primaryHref}
            className={cn(hubPrimaryButtonClass, "w-full sm:w-auto")}
          >
            <span>{primaryLabel}</span>
            <ArrowRight aria-hidden="true" className="ml-1.5 size-4 shrink-0" />
          </Link>
          <Link
            href={secondaryHref}
            className={cn(hubSecondaryButtonClass, "w-full sm:w-auto")}
          >
            <span>{secondaryLabel}</span>
          </Link>
        </div>

        <div className={cn(styles.heroStage, "mt-12 text-left md:mt-16")}>
          <div className="relative z-10">
            <EnduranceProductShowcase
              surface={surface}
              lang={lang}
              address={address}
              imageAlt={imageAlt}
              webLabel={webLabel}
              mobileLabel={mobileLabel}
              priority={false}
              paired
            />
          </div>
        </div>
      </div>
    </section>
  );
}
