import { paceBandLink } from "@/lib/pace-band-link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  schemaGraph,
  schemaId,
  webPageSchema,
} from "@/lib/seo-schema";
import styles from "./pace-charts.module.css";

const HUB_COPY = {
  en: {
    title: "Running Pace Charts (5K, 10K, Half & Marathon) — KM/Mi",
    description:
      "Free printable running pace charts in min/mile and min/km for Half Marathon, Marathon, 5K, 10K, and treadmill conversions with splits and pace bands.",
    h1: "Running Pace Charts",
    subtitle:
      "Browse goal finish-time pace charts in min/mile and min/km, expand full kilometer or mile splits, and download printable race pace bands.",
    home: "Home",
    charts: "Pace Charts",
    cards: [
      {
        badge: "15 km / 9.32 mi",
        title: "15K Pace Chart",
        body: "Goal times from 45:00 to 2:15:00, with mile and kilometer paces, 5K/10K checkpoints, full splits and a printable pace band.",
        href: "/pace-charts/15k",
        action: "Open 15K Chart",
      },
      {
        badge: "10 mi / 16.09 km",
        title: "10 Mile Pace Chart",
        body: "Goal times from 50:00 to 2:30:00 with min/mile & min/km paces, 5-mile/10K checkpoints, half marathon equivalency, and printable pace bands.",
        href: "/pace-charts/10-miles",
        action: "Open 10-Mile Chart",
      },
      {
        badge: "21.1 km / 13.1 mi",
        title: "Half Marathon Pace Chart",
        body: "Goal times from 1:10 to 3:15 with 5K/10K/15K splits, Sub-1:30 / 1:45 / Sub-2 highlights, expandable splits, and printable PNG charts.",
        href: "/pace-charts/half-marathon",
        action: "Open Half Marathon Chart",
      },
      {
        badge: "42.2 km / 26.2 mi",
        title: "Marathon Pace Chart",
        body: "Goal times from 2:30 to 5:45 with 10K/Half/30K/40K splits, Sub-3 / 3:30 / Sub-4 / BQ highlights, and printable race pace bands.",
        href: "/pace-charts/marathon",
        action: "Open Marathon Chart",
      },
      {
        badge: "mph / km/h + Incline",
        title: "Treadmill Pace Chart & Calculator",
        body: "Convert treadmill speed (3.0–12.5 mph or 5.0–20.0 km/h) and incline (0%–12%) to equivalent flat outdoor pace.",
        href: "/treadmill-pace-calculator",
        action: "Open Treadmill Chart",
      },
      {
        badge: "Interactive Hub",
        title: "Running Pace Calculator",
        body: "Pick any target pace in min/km or min/mile to view finish times from 1 km to the marathon (±5s / ±10s) and negative-split pace bands.",
        href: "/running-pace-calculator",
        action: "Open Pace Calculator",
      },
      {
        badge: "5 km / 3.11 mi",
        title: "5K Pace Chart",
        body: "Every 5K goal time from 14 to 45 minutes with 1K–4K splits, Sub-20 / Sub-25 / Sub-30 highlights, and printable race pace bands.",
        href: "/pace-charts/5k",
        action: "Open 5K Chart",
      },
      {
        badge: "10 km / 6.21 mi",
        title: "10K Pace Chart",
        body: "Every 10K goal time from 30 to 80 minutes with 2K/5K/8K splits, Sub-40 / 45 / 50 / 60 highlights, and printable pace bands.",
        href: "/pace-charts/10k",
        action: "Open 10K Chart",
      },
    ],
  },
  zh: {
    title: "跑步配速表大全｜半马、全马、跑步机与 5K/10K 配速对照表",
    description:
      "免费跑步配速表大全：涵盖半程马拉松、全程马拉松、跑步机坡度换算与 5K/10K 配速对照（支持 min/km 与 min/mile），可展开逐公里分段并下载配速手环。",
    h1: "跑步配速表大全",
    subtitle:
      "按比赛距离查看每公里与每英里配速对照表，点击任意目标完赛时间展开完整分段并下载高清配速表 PNG 或可打印手环。",
    home: "首页",
    charts: "配速表",
    cards: [
      {
        badge: "21.1 km / 13.1 mi",
        title: "半程马拉松配速表",
        body: "覆盖 1:10–3:15 完整目标完赛时间，高亮 1:30 / 1:45 / 破 2 / 2:15，支持点击展开逐公里分段与高清图下载。",
        href: "/pace-charts/half-marathon",
        action: "查看半马配速表",
      },
      {
        badge: "42.2 km / 26.2 mi",
        title: "全程马拉松配速表",
        body: "覆盖 2:30–5:45 完整完赛时间，高亮破 3 / 3:30 / 破 4 / BQ 参考线，支持展开逐段与配速手环导出。",
        href: "/pace-charts/marathon",
        action: "查看全马配速表",
      },
      {
        badge: "km/h · mph · 坡度",
        title: "跑步机配速换算器与对照表",
        body: "双向换算跑步机速度与 0%–12% 坡度对应的等效户外路跑配速，附完整速度表与坡度矩阵。",
        href: "/treadmill-pace-calculator",
        action: "打开跑步机换算",
      },
      {
        badge: "核心配速计算器",
        title: "跑步配速计算器",
        body: "选定配速即时查看 1 km 到全马多配速完赛矩阵（±5 秒 / ±10 秒），支持负配速滑块与手环打印。",
        href: "/running-pace-calculator",
        action: "打开配速计算器",
      },
      {
        badge: "5 km / 3.11 mi",
        title: "5 公里分段配速",
        body: "快速加载 5K 经典目标分段（破 20 / 破 25 / 破 30）并导出比赛配速手环。",
        href: "/running-pace-calculator?solve=time&race=5k&pm=5&ps=00&chart=5k#splits",
        action: "查看 5K 分段",
      },
      {
        badge: "10 km / 6.21 mi",
        title: "10 公里分段配速",
        body: "快速加载 10K 经典目标分段（破 40 / 45 / 50 / 60）并导出比赛配速手环。",
        href: "/running-pace-calculator?solve=time&race=10k&pm=5&ps=00&chart=10k#splits",
        action: "查看 10K 分段",
      },
    ],
  },
} as const;

export function generateStaticParams() {
  return [{ lang: "en" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (lang !== "en") return {};
  const copy = HUB_COPY.en;
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = `${siteUrl}/pace-charts`;
  const seo = optimizeSeoText({
    locale: "en",
    context: "calculator",
    title: copy.title,
    description: copy.description,
  });

  return {
    title: seo.title,
    description: seo.description,
    keywords: [
      "running pace chart",
      "race pace chart",
      "half marathon pace chart",
      "marathon pace chart",
      "treadmill pace chart",
    ],
    robots: robotsForPublicPath(lang, "/pace-charts"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(siteUrl, "/pace-charts"),
    },
  };
}

export default async function PaceChartsIndexPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "en") notFound();
  setRequestLocale(lang);
  const copy = HUB_COPY.en;
  const prefix = "";
  const band = paceBandLink(lang);
  const cards = band
    ? [{ ...band, body: band.description }, ...copy.cards]
    : copy.cards;
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = `${siteUrl}/pace-charts`;

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.h1,
      description: copy.description,
      lang,
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: copy.home, item: `${siteUrl}${prefix}/` },
        { name: copy.charts, item: pageUrl },
      ],
    }),
  ]);

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className={styles.shell}>
        <div className={styles.stack}>
          <header className={styles.header}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <a href={`${prefix}/`}>{copy.home}</a>
              <span aria-hidden>/</span>
              <span>{copy.charts}</span>
            </nav>
            <h1 className={styles.heroTitle}>{copy.h1}</h1>
            <p className={styles.heroSubtitle}>{copy.subtitle}</p>
          </header>

          <div className={styles.hubGrid}>
            {cards.map((card) => (
              <TrackedLink
                key={card.href}
                href={`${prefix}${card.href}`}
                rel={card.href.includes("?") ? "nofollow" : undefined}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: `${prefix}${card.href}`,
                  label: card.title,
                  location: "pace_charts_hub",
                }}
                className={styles.hubCard}
              >
                <span className={styles.hubCardBadge}>{card.badge}</span>
                <h2 className={styles.hubCardTitle}>{card.title}</h2>
                <p className={styles.hubCardBody}>{card.body}</p>
                <span className={styles.hubCardAction}>{card.action} →</span>
              </TrackedLink>
            ))}
          </div>
        </div>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="plan"
      />
    </div>
  );
}
