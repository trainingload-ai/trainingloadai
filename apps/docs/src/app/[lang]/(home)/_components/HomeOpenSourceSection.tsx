import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CodeXml,
  Database,
  Download,
  Laptop,
  Scale,
} from "lucide-react";
import { SiGithub } from "@icons-pack/react-simple-icons";
import { getTranslations } from "next-intl/server";
import { withLocalePath } from "@/lib/locale-url";
import styles from "./home-landing.module.css";

const PUBLIC_REPOSITORY_URL =
  "https://github.com/trainingload-ai/trainingloadai";

export type HomeOpenSourceCopy = {
  eyebrow: string;
  title: string;
  body: string;
  repositoryLabel: string;
  licenseLabel: string;
  sourceCta: string;
  docsCta: string;
  items: Array<{
    title: string;
    description: string;
  }>;
};

const itemIcons = [CodeXml, Database, Scale] as const;

export async function HomeOpenSourceSection({
  copy,
  lang,
}: {
  copy: HomeOpenSourceCopy;
  lang: string;
}) {
  const t = await getTranslations({
    locale: lang,
    namespace: "productReleases",
  });
  const downloadPath = withLocalePath(lang, "/download/macos");

  return (
    <section id="open-source" className={styles.section}>
      <div
        className={`${styles.shell} grid gap-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-center lg:gap-14`}
      >
        <div className="order-1 lg:order-2">
          <h2 className={styles.sectionTitle}>{copy.title}</h2>
          <p className={styles.sectionCopy}>{copy.body}</p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <a
              href={PUBLIC_REPOSITORY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.primaryButton}
            >
              <SiGithub aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.sourceCta}</span>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
            </a>
            <Link
              href={withLocalePath(lang, "/docs/self-host")}
              className={styles.secondaryButton}
            >
              <span>{copy.docsCta}</span>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </div>

          <nav aria-labelledby="open-source-install" className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h3
                id="open-source-install"
                className="text-sm font-semibold text-foreground"
              >
                {t("homeTitle")}
              </h3>
              <Link
                href={withLocalePath(lang, "/releases#macos")}
                className={styles.inlineActionLink}
              >
                <span>{t("history.heading")}</span>
                <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
              </Link>
            </div>

            <div
              data-home-card="true"
              className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card border-0 bg-surface p-4"
            >
              <div className="flex min-w-0 flex-[1_1_13rem] items-center gap-3">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-card text-foreground shadow-card dark:bg-surface-strong dark:shadow-none">
                  <Laptop aria-hidden="true" className="size-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {t("macos.title")}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {t("macos.requirements")}
                  </p>
                </div>
              </div>
              <a
                href={downloadPath}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-88 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Download aria-hidden="true" className="size-3.5" />
                <span>{t("macos.downloadLatest")}</span>
              </a>
            </div>
          </nav>
        </div>

        <div
          data-home-card="true"
          className="order-2 overflow-hidden rounded-overlay border-0 bg-surface p-6 sm:p-7 lg:order-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-divider">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-card text-foreground shadow-card dark:bg-surface-strong dark:shadow-none">
                <SiGithub aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">
                  {copy.repositoryLabel}
                </p>
                <p className="mt-0.5 truncate font-mono text-sm font-semibold text-foreground">
                  trainingload-ai/trainingloadai
                </p>
              </div>
            </div>
            <span className="w-fit rounded-badge bg-card px-2.5 py-1 font-mono text-xs font-medium text-muted-foreground shadow-card dark:bg-surface-strong dark:shadow-none">
              {copy.licenseLabel}
            </span>
          </div>

          <div className="divide-y divide-divider">
            {copy.items.map((item, index) => {
              const Icon = itemIcons[index] ?? CodeXml;

              return (
                <div
                  key={item.title}
                  className="grid gap-3 py-5 first:pt-5 last:pb-0 sm:grid-cols-[2.25rem_1fr]"
                >
                  <span className="inline-flex size-9 items-center justify-center rounded-control bg-card text-muted-foreground shadow-card dark:bg-surface-strong dark:shadow-none">
                    <Icon aria-hidden="true" className="size-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
