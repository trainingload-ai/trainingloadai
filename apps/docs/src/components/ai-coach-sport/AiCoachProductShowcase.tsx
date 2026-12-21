"use client";

import { useId, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { productScreenshotUrl } from "@/lib/product-screenshot-url.mjs";
import { resolveCoachScreenshotLocale } from "@/lib/ai-coach-pages";
import styles from "./ai-coach-sport.module.css";

type SurfaceView = "calendar" | "coach";

export function AiCoachProductShowcase({
  lang,
  tabAriaLabel,
  coachTabLabel,
  calendarTabLabel,
  coachAlt,
  calendarAlt,
}: {
  lang: string;
  tabAriaLabel: string;
  coachTabLabel: string;
  calendarTabLabel: string;
  coachAlt: string;
  calendarAlt: string;
}) {
  const id = useId();
  const [view, setView] = useState<SurfaceView>("calendar");
  const screenshotLocale = resolveCoachScreenshotLocale(lang);

  const views: ReadonlyArray<{
    id: SurfaceView;
    label: string;
    alt: string;
    lightSrc: string;
    darkSrc: string;
  }> = [
    {
      id: "calendar",
      label: calendarTabLabel,
      alt: calendarAlt,
      lightSrc: productScreenshotUrl(
        `/5k-training-plan/web-calendar-v2-${screenshotLocale}.png`,
      ),
      darkSrc: productScreenshotUrl(
        `/5k-training-plan/web-calendar-dark-v2-${screenshotLocale}.png`,
      ),
    },
    {
      id: "coach",
      label: coachTabLabel,
      alt: coachAlt,
      lightSrc: productScreenshotUrl(
        `/5k-training-plan/web-coach-v2-${screenshotLocale}.png`,
      ),
      darkSrc: productScreenshotUrl(
        `/5k-training-plan/web-coach-dark-v2-${screenshotLocale}.png`,
      ),
    },
  ];

  const activeView = views.find((item) => item.id === view) ?? views[0];

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextIndex = (index + 1) % views.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = views.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = views[nextIndex];
    setView(target.id);
    document.getElementById(`${id}-tab-${target.id}`)?.focus();
  }

  return (
    <div>
      <div className={styles.showcaseTabs}>
        <div
          role="tablist"
          aria-label={tabAriaLabel}
          className={styles.tabList}
        >
          {views.map((item, index) => (
            <button
              key={item.id}
              id={`${id}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={view === item.id}
              aria-controls={`${id}-panel`}
              tabIndex={view === item.id ? 0 : -1}
              className={styles.tabButton}
              onClick={() => setView(item.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-${activeView.id}`}
        className={styles.screenshotFrame}
      >
        <Image
          key={`${activeView.id}-light`}
          src={activeView.lightSrc}
          alt={activeView.alt}
          width={1440}
          height={960}
          unoptimized
          loading="eager"
          fetchPriority="high"
          className="block h-auto w-full dark:hidden"
        />
        <Image
          key={`${activeView.id}-dark`}
          src={activeView.darkSrc}
          alt={activeView.alt}
          width={1440}
          height={960}
          unoptimized
          loading="eager"
          fetchPriority="high"
          className="hidden h-auto w-full dark:block"
        />
      </div>
    </div>
  );
}
