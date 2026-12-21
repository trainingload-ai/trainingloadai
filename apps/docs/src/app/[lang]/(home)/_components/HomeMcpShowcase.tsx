import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowRight, ExternalLink } from "lucide-react";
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
import {
  McpClientBrandGlyph,
  McpSourceBrandIcon,
} from "@/components/mcp/McpBrandIcons";
import { McpCopyAction } from "@/components/mcp/McpCopyAction";
import styles from "./home-landing.module.css";

const stepLink =
  "inline-flex min-h-[34px] items-center gap-1.5 text-[13.5px] font-medium text-foreground hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function SetupStep({
  number,
  title,
  detail,
  description,
  children,
}: {
  number: number;
  title: string;
  detail: ReactNode;
  description: string;
  children: ReactNode;
}) {
  return (
    <li className="min-w-0">
      <article className="flex h-full flex-col rounded-[16px] border-0 bg-card px-6 py-[22px] shadow-card dark:bg-[#151517]">
        <header className="flex items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 text-base font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]">
            <span
              aria-hidden="true"
              className="grid size-[22px] shrink-0 place-items-center rounded-full bg-foreground/[0.08] text-xs tabular-nums"
            >
              {number}
            </span>
            {title}
          </h3>
          {detail}
        </header>
        <p className="mt-3 text-sm leading-[1.58] tracking-[-0.015em] text-pretty text-muted-foreground">
          {description}
        </p>
        <footer className="mt-auto flex flex-wrap items-center gap-x-3.5 gap-y-2.5 pt-[18px]">
          {children}
        </footer>
      </article>
    </li>
  );
}

export async function HomeMcpShowcase({
  lang,
  prefix,
  appUrl,
}: {
  lang: string;
  prefix: string;
  appUrl: string;
}) {
  const [t, landing] = await Promise.all([
    getTranslations({ locale: lang, namespace: "home.mcpShowcase" }),
    getTranslations({ locale: lang, namespace: "features.mcp.landing" }),
  ]);
  const stats = t.raw("stats") as { value: string; label: string }[];
  const connectHref = `${prefix}/docs/mcp/connect`;

  return (
    <section id="mcp" className={`${styles.section} ${styles.mcpBand}`}>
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
          copy={landing.raw("hero.demo") as McpHeroDemoCopy}
          href={connectHref}
        />
      </div>

      <ol role="list" className={`${styles.shell} ${styles.mcpSteps}`}>
        <SetupStep
          number={1}
          title={t("account.title")}
          detail={
            <span className="shrink-0 text-xs font-medium text-muted-foreground">
              {t("account.tag")}
            </span>
          }
          description={t("account.description")}
        >
          <Link href={appUrl} className={stepLink}>
            {t("account.action")}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </SetupStep>

        <SetupStep
          number={2}
          title={t("platform.title")}
          detail={
            <span className={styles.stepIcons} aria-hidden="true">
              {(["garmin", "coros", "strava", "appleHealth"] as const).map(
                (id) => (
                  <McpSourceBrandIcon key={id} id={id} glyphOnly />
                ),
              )}
            </span>
          }
          description={t("platform.description")}
        >
          <a href="#platforms" className={stepLink}>
            {t("platform.action")}
            <ArrowDown aria-hidden="true" className="size-3.5" />
          </a>
        </SetupStep>

        <SetupStep
          number={3}
          title={t("setup.title")}
          detail={
            <span className={styles.stepIcons} aria-hidden="true">
              {(["claude", "chatgpt", "gemini", "codex"] as const).map((id) => (
                <McpClientBrandGlyph key={id} id={id} />
              ))}
            </span>
          }
          description={t("setup.description")}
        >
          <McpCopyAction
            value={landing.raw("connectSection.configurator.oneClick.prompt")}
            copyLabel={t("setup.copy")}
            copiedLabel={landing("connectSection.configurator.copied")}
            failedLabel={landing("connectSection.configurator.copyFailed")}
            variant="primary"
            className={styles.stepCopy}
          />
          <Link
            href={`${prefix}/features/mcp#connect-client`}
            className={stepLink}
          >
            {t("setup.guide")}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </SetupStep>
      </ol>

      <div id="platforms" className={`${styles.shell} scroll-mt-32`}>
        <McpHubDiagram
          variant="home"
          lang={lang}
          copy={landing.raw("hero.architecture") as McpHubDiagramCopy}
        />
      </div>
    </section>
  );
}
