import Link from "next/link";
import { ArrowRight, ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { TrackedLink } from "@/components/TrackedLink";
import {
  McpHeroDemo,
  type McpHeroDemoCopy,
} from "@/components/mcp/McpHeroDemo";
import {
  McpHubDiagram,
  type McpHubDiagramCopy,
} from "@/components/mcp/McpHubDiagram";
import styles from "./home-landing.module.css";

export async function HomeMcpShowcase({
  lang,
  prefix,
}: {
  lang: string;
  prefix: string;
}) {
  const [t, hero] = await Promise.all([
    getTranslations({ locale: lang, namespace: "home.mcpShowcase" }),
    getTranslations({ locale: lang, namespace: "features.mcp.landing.hero" }),
  ]);
  const stats = t.raw("stats") as { value: string; label: string }[];
  const connectHref = `${prefix}/docs/mcp/connect`;

  return (
    <section id="mcp" className={styles.section}>
      <div
        className={`${styles.shell} grid gap-10 lg:grid-cols-[minmax(0,0.44fr)_minmax(0,0.56fr)] lg:items-center lg:gap-14`}
      >
        <div className="min-w-0">
          <h2 className={styles.sectionTitle}>{t("title")}</h2>
          <p className={styles.sectionCopy}>{t("description")}</p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <TrackedLink
              href={`${prefix}/features/mcp`}
              eventName="home_mcp_feature_click"
              eventProperties={{ placement: "mcp_showcase" }}
              className={styles.primaryButton}
            >
              <span>{t("primary")}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </TrackedLink>
            <Link href={connectHref} className={styles.secondaryButton}>
              <span>{t("secondary")}</span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>

          <dl className="mt-9 grid grid-cols-3 gap-3 sm:gap-4">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className="flex min-w-0 flex-col justify-between gap-1"
              >
                <dt className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                  {stat.label}
                </dt>
                <dd className="font-display mt-1 text-2xl font-bold leading-none tracking-[-0.03em] tabular-nums text-foreground sm:text-3xl lg:text-4xl">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <McpHeroDemo
          className="min-w-0 scheme-dark"
          copy={hero.raw("demo") as McpHeroDemoCopy}
          href={connectHref}
        />
      </div>

      <div id="platforms" className={`${styles.shell} mt-[68px] scroll-mt-32`}>
        <McpHubDiagram
          variant="home"
          lang={lang}
          copy={hero.raw("architecture") as McpHubDiagramCopy}
        />
      </div>
    </section>
  );
}
