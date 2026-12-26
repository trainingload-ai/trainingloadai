import { TrackedLink } from "@/components/TrackedLink";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Cloud,
  Download,
  Laptop,
} from "lucide-react";
import { SiGithub } from "@icons-pack/react-simple-icons";
import { getTranslations } from "next-intl/server";
import { withLocalePath } from "@/lib/locale-url";
import styles from "./home-landing.module.css";

const PUBLIC_REPOSITORY_URL =
  "https://github.com/trainingload-ai/trainingloadai";
const action =
  "inline-flex h-[38px] items-center gap-1.5 rounded-[9px] border-0 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const secondaryAction = `${action} bg-foreground/[0.06] px-3.5 text-foreground hover:bg-foreground/10`;
const inlineLink = `${action} text-muted-foreground hover:text-foreground`;

function DeploymentCard({
  icon,
  title,
  tag,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  tag: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      data-home-card="true"
      className="flex min-w-0 flex-col rounded-[18px] border-0 bg-card p-7 shadow-card"
    >
      <header className="flex items-center justify-between gap-1">
        <h3 className="flex min-w-0 items-center gap-1 text-[17px] font-semibold leading-tight tracking-[-0.04em] [overflow-wrap:anywhere]">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] [&>svg]:size-4"
          >
            {icon}
          </span>
          {title}
        </h3>
        <span className="rounded-full bg-foreground/[0.05] px-2.5 py-0.5 text-center font-mono text-xs tracking-[-0.065em] text-balance text-muted-foreground [word-spacing:-0.25em]">
          {tag}
        </span>
      </header>
      <p className="mt-3.5 text-[14.5px] leading-[1.6] text-pretty text-muted-foreground">
        {description}
      </p>
      <footer className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-6">
        {children}
      </footer>
    </article>
  );
}

export async function HomeOpenSourceSection({
  lang,
  appUrl,
}: {
  lang: string;
  appUrl: string;
}) {
  const t = await getTranslations({
    locale: lang,
    namespace: "home.openSource",
  });

  return (
    <section id="open-source" className={`${styles.section} ${styles.band}`}>
      <div className="mx-auto w-full max-w-[1392px] px-4 md:px-6">
        <header className="text-center">
          <h2 className={styles.sectionTitle}>{t("title")}</h2>
          <p className="mx-auto mt-4 max-w-[58ch] text-balance text-[15px] leading-relaxed text-muted-foreground md:text-base">
            {t("body")}
          </p>
        </header>
        <div className="mt-12 grid grid-cols-1 gap-3.5 min-[960px]:grid-cols-3 min-[960px]:gap-5">
          <DeploymentCard
            icon={<Cloud />}
            title={t("cloud.title")}
            tag={t("cloud.tag")}
            description={t("cloud.description")}
          >
            <TrackedLink
              eventName="marketing_cta_clicked"
              eventProperties={{
                destination: "app",
                location: "home",
                href: appUrl,
              }}
              href={appUrl}
              className={`${action} bg-foreground px-4 text-background hover:bg-foreground/90`}
            >
              {t("cloud.start")}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </TrackedLink>
          </DeploymentCard>

          <DeploymentCard
            icon={<Laptop />}
            title={t("mac.title")}
            tag={t("mac.tag")}
            description={t("mac.description")}
          >
            <TrackedLink
              prefetch={false}
              eventName="download_clicked"
              eventProperties={{ destination: "macos", location: "home" }}
              href={withLocalePath(lang, "/download/macos")}
              className={secondaryAction}
            >
              <Download aria-hidden="true" className="size-3.5" />
              {t("mac.download")}
            </TrackedLink>
            <Link
              href={withLocalePath(lang, "/releases#macos")}
              className={inlineLink}
            >
              {t("mac.notes")}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </DeploymentCard>

          <DeploymentCard
            icon={<SiGithub />}
            title={t("selfHost.title")}
            tag={t("selfHost.tag")}
            description={t.rich("selfHost.description", {
              repo: (name) => (
                <code className="font-mono text-[12.5px] tracking-tight text-foreground [overflow-wrap:anywhere]">
                  {name}
                </code>
              ),
            })}
          >
            <a
              href={PUBLIC_REPOSITORY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={secondaryAction}
            >
              {t("selfHost.source")}
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
            <Link
              href={withLocalePath(lang, "/docs/self-host")}
              className={inlineLink}
            >
              {t("selfHost.docs")}
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </DeploymentCard>
        </div>
      </div>
    </section>
  );
}
