import Link from "next/link";
import { ArrowRight, ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { TrackedLink } from "@/components/TrackedLink";
import { HomeMcpStage } from "./HomeMcpStage";
import styles from "./home-landing.module.css";

function mcpStatCopy(lang: string) {
  const normalized = lang.toLowerCase();
  if (normalized.startsWith("zh-hant")) {
    return [
      { value: "23", label: "MCP 工具" },
      { value: "11", label: "細粒度 OAuth 權限" },
      { value: "100%", label: "寫入須對話確認" },
    ];
  }
  if (normalized.startsWith("zh")) {
    return [
      { value: "23", label: "MCP 工具" },
      { value: "11", label: "细粒度 OAuth 权限" },
      { value: "100%", label: "写入须对话确认" },
    ];
  }
  if (normalized.startsWith("ja")) {
    return [
      { value: "23", label: "MCP ツール" },
      { value: "11", label: "OAuth 権限スコープ" },
      { value: "100%", label: "書き込み確認必須" },
    ];
  }
  return [
    { value: "23", label: "MCP tools" },
    { value: "11", label: "OAuth scopes" },
    { value: "100%", label: "Write confirmation" },
  ];
}

export async function HomeMcpShowcase({
  lang,
  prefix,
}: {
  lang: string;
  prefix: string;
}) {
  const t = await getTranslations({
    locale: lang,
    namespace: "home.mcpShowcase",
  });
  const stats = mcpStatCopy(lang);

  return (
    <section id="mcp" className={`${styles.section} ${styles.band}`}>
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
            <Link
              href={`${prefix}/docs/mcp/connect`}
              className={styles.secondaryButton}
            >
              <span>{t("secondary")}</span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>

          {/* Frameless Tailark Dusk Typographic Stats directly on --background */}
          <dl className="mt-9 grid grid-cols-3 gap-3 border-t border-divider pt-6 sm:gap-4">
            {stats.map((stat) => (
              <div key={stat.label} className="min-w-0">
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

        <HomeMcpStage lang={lang} />
      </div>
    </section>
  );
}
