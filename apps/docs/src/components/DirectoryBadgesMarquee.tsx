"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { i18n } from "@/lib/i18n";
import { isSelfHostedDocs } from "@/lib/telemetry-config.mjs";
import styles from "./directory-badges-marquee.module.css";

const directoryBadges = [
  {
    name: "Startup Fame",
    href: "https://startupfa.me/s/trainingloadai?utm_source=www.trainingload.ai",
    src: "https://startupfa.me/badge?t=small&theme=light",
    darkSrc: "https://startupfa.me/badge?t=small&theme=dark",
    alt: "Trainingload.ai - Featured on Startup Fame",
    width: 240,
    height: 36,
    className: "",
  },
  {
    name: "Fazier",
    href: "https://fazier.com",
    src: "https://fazier.com/api/v1/public/badges/launch_badges.svg?badge_type=launched&theme=neutral",
    alt: "Launched on Fazier",
    width: 103,
    height: 44,
    className: "rounded-control dark:bg-foreground dark:px-1.5 dark:py-0.5",
  },
  {
    name: "Appa List",
    href: "https://appalist.com/ai/trainingload",
    src: "https://appalist.com/assets/images/badge.png",
    alt: "Appa List",
    width: 167,
    height: 54,
    className: "",
  },
  {
    name: "BuiltByIndies",
    href: "https://builtbyindies.com/products/trainingload-ai?utm_source=badge&utm_medium=embed&utm_campaign=live",
    src: "https://builtbyindies.com/badge/15768eea-7092-42d3-a7f5-e73680315535.svg",
    alt: "BuiltByIndies",
    width: 250,
    height: 60,
    className: "",
  },
  {
    name: "Launch Llama Tools",
    href: "https://tools.launchllama.co/products/trainingload-ai",
    src: "https://tools.launchllama.co/featured-badge-white.jpg?v=5",
    alt: "Launch Llama Tools",
    width: 200,
    height: 52,
    className: "",
    secondaryLink: {
      href: "https://mcpshelf.co/?utm_source=badge&utm_medium=referral",
      label: "Launch your MCP",
    },
  },
  {
    name: "StartupTrusted",
    href: "https://startuptrusted.com?ref=trainingload.ai",
    src: "https://startuptrusted.com/api/badge?type=top&style=light",
    alt: "Running & Cycling Training App + AI Coach | Trainingload.ai on StartupTrusted",
    width: 240,
    height: 54,
    className: "",
  },
];

export function DirectoryBadgesMarquee() {
  const pathname = usePathname();
  const isHomepage =
    pathname === "/" || i18n.languages.some((lang) => pathname === `/${lang}`);

  if (!isHomepage || isSelfHostedDocs()) return null;

  return (
    <div
      className={`${styles.root} mx-auto mb-6 max-w-[1440px] border-y border-border/70 py-1`}
    >
      <div className={styles.viewport}>
        <div className={styles.track}>
          {[false, true].map((duplicate) => (
            <div
              key={String(duplicate)}
              className={styles.group}
              aria-hidden={duplicate || undefined}
            >
              {directoryBadges.map((badge) => {
                const badgeImages = (
                  <>
                    <Image
                      src={badge.src}
                      alt={duplicate ? "" : badge.alt}
                      width={badge.width}
                      height={badge.height}
                      unoptimized
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className={`${styles.badge} ${badge.darkSrc ? "dark:hidden" : ""}`}
                    />
                    {badge.darkSrc ? (
                      <Image
                        src={badge.darkSrc}
                        alt={duplicate ? "" : badge.alt}
                        width={badge.width}
                        height={badge.height}
                        unoptimized
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className={`${styles.badge} hidden dark:block`}
                      />
                    ) : null}
                  </>
                );

                return (
                  <div
                    key={badge.name}
                    className="flex shrink-0 flex-col items-center"
                  >
                    {duplicate ? (
                      <span
                        className={`${badge.className} inline-flex min-h-11 items-center`}
                      >
                        {badgeImages}
                      </span>
                    ) : (
                      <a
                        href={badge.href}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className={`${badge.className} inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring`}
                      >
                        {badgeImages}
                      </a>
                    )}
                    {badge.secondaryLink ? (
                      duplicate ? (
                        <span
                          lang="en"
                          className="inline-flex min-h-6 items-center text-[10px] font-semibold leading-none tracking-[0.02em] text-muted-foreground"
                        >
                          {badge.secondaryLink.label}
                        </span>
                      ) : (
                        <a
                          href={badge.secondaryLink.href}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          lang="en"
                          className="inline-flex min-h-6 items-center text-[10px] font-semibold leading-none tracking-[0.02em] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {badge.secondaryLink.label}
                        </a>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
