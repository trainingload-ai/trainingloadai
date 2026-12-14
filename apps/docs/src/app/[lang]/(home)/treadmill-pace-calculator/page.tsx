import type { Metadata } from "next";
import { i18n } from "@/lib/i18n";
import { setRequestLocale } from "next-intl/server";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { ToolFaqItem } from "@/components/ToolPageLayout";
import { TrackedLink } from "@/components/TrackedLink";
import {
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  localePrefix,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { optimizeSeoText } from "@/lib/seo-metadata";
import {
  breadcrumbSchema,
  faqPageSchema,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";
import { TreadmillPaceClient } from "./client";
import styles from "./treadmill-pace-calculator.module.css";

const COPY_BY_LOCALE = {
  en: {
    title: "Treadmill Pace Chart & Calculator — mph/kph & Incline",
    description:
      "Convert treadmill mph or km/h and incline (0–12%) to equivalent outdoor min/mile and min/km pace. Includes full treadmill speed and incline charts + PNG.",
    h1: "Treadmill Pace Chart & Calculator",
    subtitle:
      "Convert treadmill speed (mph or km/h) and incline into equivalent flat road pace, or find the exact treadmill setting for your goal race pace.",
    home: "Home",
    tools: "Tools",
    converterTitle: "Treadmill Converter",
    speedToPace: "Speed → Pace",
    paceToSpeed: "Pace → Speed",
    speedLabel: "Treadmill speed",
    inclineLabel: "Incline grade",
    roadPaceLabel: "Target road pace",
    minutes: "Minutes",
    seconds: "Seconds",
    equivMile: "Road pace / mile",
    equivKm: "Road pace / km",
    rawPace: "Belt pace (0%)",
    setSpeed: "Set treadmill to",
    speedTableTitle: "Treadmill Speed to Pace Conversion Chart",
    speedTableLead:
      "Flat treadmill speeds from 3.0 to 12.5 mph (or 5.0 to 20.0 km/h) with exact min/mile, min/km, and projected 5K, 10K, half marathon, and marathon times.",
    inclineTableTitle: "Treadmill Incline Equivalent Pace Chart",
    inclineTableLead:
      "Equivalent flat outdoor running pace across 0% to 6% treadmill grades using the ACSM metabolic running equation.",
    colSpeed: "Treadmill Speed",
    colAltSpeed: "Alt Speed",
    colMile: "Pace / Mile",
    colKm: "Pace / KM",
    downloadPng: "Download Chart PNG",
    printChart: "Print / Save PDF",
    pngAlt: "Treadmill pace chart converting mph and km/h to min/mile, min/km, and race finish times",
    faqTitle: "Treadmill Pace FAQ",
    faqs: [
      {
        question: "Why is 1% incline recommended on a treadmill?",
        answer:
          "Outdoor running includes air resistance that does not exist indoors. Research shows setting a 1% treadmill incline roughly matches the energy cost of running outdoors on flat ground at moderate-to-fast speeds.",
      },
      {
        question: "How do I convert treadmill mph to min/mile manually?",
        answer:
          "Divide 60 by your speed in mph to get minutes per mile. For example, 60 ÷ 7.5 mph = 8.0 minutes per mile (8:00 min/mile). For km/h to min/km, divide 60 by km/h.",
      },
      {
        question: "Why does my watch pace differ from the treadmill display?",
        answer:
          "Indoor watches estimate distance from wrist cadence and stride length, which can drift from the belt speed. Meanwhile, older treadmill belts can also lose calibration over time.",
      },
      {
        question: "What treadmill speed is a 9-minute mile or 5:00 min/km?",
        answer:
          "A 9:00 min/mile equals 6.67 mph (10.7 km/h) at 0% incline. A 5:00 min/km pace equals 12.0 km/h (7.46 mph) at 0% incline.",
      },
    ],
    relatedTitle: "Related Pace Tools & Charts",
    related: [
      [
        "/treadmill-calorie-calculator",
        "Treadmill Calorie Calculator (Speed & Incline)",
      ],
      ["/race-pace-conversion-chart", "Race Pace Conversion Chart"],
      ["/running-pace-calculator", "Running Pace Calculator"],
      ["/pace-charts", "All Running Pace Charts"],
      ["/pace-charts/5k", "5K Pace Chart"],
      ["/pace-charts/10k", "10K Pace Chart"],
      ["/pace-charts/half-marathon", "Half Marathon Pace Chart"],
      ["/pace-charts/marathon", "Marathon Pace Chart"],
      ["/vdot-calculator", "VDOT Training Pace Calculator"],
    ] as const,
  },
  zh: {
    title: "跑步机配速换算器与对照表｜km/h、mph 与坡度等效路跑配速",
    description:
      "免费跑步机配速计算器与对照表：输入 km/h 或 mph 与坡度（0%–12%），用 ACSM 代谢公式换算等效户外路跑配速及 5K、10K、半马、全马用时，支持高清表图下载。",
    h1: "跑步机配速换算器与对照表",
    subtitle:
      "将跑步机速度（km/h 或 mph）与坡度换算为等效户外平地配速，或根据目标路跑配速反算跑步机应设定的速度。",
    home: "首页",
    tools: "工具",
    converterTitle: "跑步机配速换算",
    speedToPace: "速度 → 配速",
    paceToSpeed: "配速 → 速度",
    speedLabel: "跑步机速度",
    inclineLabel: "坡度设置",
    roadPaceLabel: "目标路跑配速",
    minutes: "分",
    seconds: "秒",
    equivMile: "等效配速 / 英里",
    equivKm: "等效配速 / 公里",
    rawPace: "平坡跑带配速",
    setSpeed: "跑步机设定速度",
    speedTableTitle: "跑步机速度与配速对照表",
    speedTableLead:
      "覆盖 3.0–12.5 mph（或 5.0–20.0 km/h）完整档位，列出每英里/每公里配速及对应 5K、10K、半马和全马完赛用时。",
    inclineTableTitle: "跑步机坡度等效路跑配速矩阵",
    inclineTableLead:
      "基于 ACSM 跑步代谢方程，对照 0%–6% 坡度下不同跑步机速度对应的平地等效配速。",
    colSpeed: "跑步机速度",
    colAltSpeed: "换算速度",
    colMile: "min/mile",
    colKm: "min/km",
    downloadPng: "下载高清配速表 PNG",
    printChart: "打印 / 保存 PDF",
    pngAlt: "跑步机配速对照表：mph 与 km/h 换算每英里、每公里配速及比赛用时",
    faqTitle: "跑步机配速常见问题",
    faqs: [
      {
        question: "为什么跑步机通常建议设置 1% 坡度？",
        answer:
          "室内跑步缺少风阻，研究显示在中等及以上配速下，将跑步机坡度设为 1% 可以较准确地模拟室外平路跑的能量消耗。",
      },
      {
        question: "怎么把 km/h 或 mph 手算成跑步配速？",
        answer:
          "用 60 除以 km/h 即得每公里分钟数，例如 60 ÷ 12 km/h = 5:00 min/km；用 60 除以 mph 即得每英里分钟数。",
      },
      {
        question: "为什么手表显示的速度和跑步机面板不一致？",
        answer:
          "室内模式下手表靠摆臂步频估算步幅，与跑带实际速度存在偏差；同时商用或家用跑步机使用久了也可能出现跑带校准漂移。",
      },
      {
        question: "5 分速（5:00 min/km）在跑步机上要调到多少？",
        answer:
          "0% 坡度下 5:00 min/km 对应 12.0 km/h（7.46 mph）；如果设置了 1% 坡度，同等负荷下约对应 11.5 km/h。",
      },
    ],
    relatedTitle: "相关配速工具与配速表",
    related: [
      ["/running-pace-calculator", "跑步配速计算器"],
      ["/pace-charts", "全部跑步配速表"],
      ["/pace-charts/half-marathon", "半程马拉松配速表"],
      ["/pace-charts/marathon", "全程马拉松配速表"],
      ["/vdot-calculator", "VDOT 训练配速计算器"],
    ] as const,
  },
} as const;

function getCopy() {
  return COPY_BY_LOCALE.en;
}

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const copy = getCopy();
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = `${siteUrl}/treadmill-pace-calculator`;
  const ogImageUrl = `${siteUrl}/images/charts/treadmill-pace-chart-mph-to-min-mile.png`;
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
      "treadmill pace chart",
      "treadmill pace calculator",
      "treadmill pace conversion",
      "treadmill speed to pace",
      "treadmill incline pace chart",
    ],
    robots: robotsForPublicPath(lang, "/treadmill-pace-calculator"),
    alternates: {
      canonical: pageUrl,
      languages: absoluteAlternatesForPath(
        siteUrl,
        "/treadmill-pace-calculator",
      ),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      type: "website",
      url: pageUrl,
      images: [{ url: ogImageUrl }],
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images: [ogImageUrl],
    },
  };
}

export default async function TreadmillPaceCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  setRequestLocale(lang);
  const copy = getCopy();
  const prefix = localePrefix(lang);
  const siteUrl = (
    process.env.NEXT_PUBLIC_BASE_URL ?? "https://www.trainingload.ai"
  ).replace(/\/+$/, "");
  const pageUrl = `${siteUrl}/treadmill-pace-calculator`;
  const appId = schemaId(pageUrl, "app");

  const jsonLd = schemaGraph([
    webPageSchema({
      id: schemaId(pageUrl, "webpage"),
      url: pageUrl,
      name: copy.h1,
      description: copy.description,
      lang,
      mainEntityId: appId,
    }),
    webApplicationSchema({
      id: appId,
      url: pageUrl,
      name: copy.h1,
      applicationCategory: "HealthApplication",
      description: copy.description,
      featureList: [
        "Convert treadmill mph and km/h to min/mile and min/km",
        "ACSM incline-adjusted equivalent flat road pace (0%–12%)",
        "Reverse road pace to treadmill speed calculator",
        "Complete treadmill speed and incline conversion charts",
        "Printable PNG and PDF reference chart",
      ],
    }),
    breadcrumbSchema({
      id: schemaId(pageUrl, "breadcrumb"),
      items: [
        { name: copy.home, item: `${siteUrl}${prefix}/` },
        { name: copy.tools, item: `${siteUrl}${prefix}/tools` },
        { name: copy.h1, item: pageUrl },
      ],
    }),
    faqPageSchema({
      id: schemaId(pageUrl, "faq"),
      mainEntity: copy.faqs.map((item) => ({
        question: item.question,
        answer: item.answer,
      })),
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
              <a href={`${prefix}/tools`}>{copy.tools}</a>
              <span aria-hidden>/</span>
              <span>{copy.h1}</span>
            </nav>
            <h1 className={styles.heroTitle}>{copy.h1}</h1>
            <p className={styles.heroSubtitle}>{copy.subtitle}</p>
          </header>

          <TreadmillPaceClient
            copy={{
              converterTitle: copy.converterTitle,
              speedToPace: copy.speedToPace,
              paceToSpeed: copy.paceToSpeed,
              speedLabel: copy.speedLabel,
              inclineLabel: copy.inclineLabel,
              roadPaceLabel: copy.roadPaceLabel,
              minutes: copy.minutes,
              seconds: copy.seconds,
              equivMile: copy.equivMile,
              equivKm: copy.equivKm,
              rawPace: copy.rawPace,
              setSpeed: copy.setSpeed,
              speedTableTitle: copy.speedTableTitle,
              speedTableLead: copy.speedTableLead,
              inclineTableTitle: copy.inclineTableTitle,
              inclineTableLead: copy.inclineTableLead,
              colSpeed: copy.colSpeed,
              colAltSpeed: copy.colAltSpeed,
              colMile: copy.colMile,
              colKm: copy.colKm,
              downloadPng: copy.downloadPng,
              printChart: copy.printChart,
              pngAlt: copy.pngAlt,
            }}
          />

          <section id="faq" className={styles.section}>
            <h2 className={styles.sectionTitle}>{copy.faqTitle}</h2>
            <div className={styles.faqTwoCol}>
              {copy.faqs.map((item) => (
                <ToolFaqItem
                  key={item.question}
                  question={
                    <h4 className={styles.faqQuestionHeading}>
                      {item.question}
                    </h4>
                  }
                >
                  <p>{item.answer}</p>
                </ToolFaqItem>
              ))}
            </div>
          </section>

          <section id="related" className={styles.section}>
            <h2 className={styles.sectionTitle}>{copy.relatedTitle}</h2>
            <div className={styles.relatedGrid}>
              {copy.related.map(([href, label]) => {
                const targetHref = isEnglishOnlyIndexedPath(href)
                  ? href
                  : `${prefix}${href}`;
                return (
                  <TrackedLink
                    key={href}
                    href={targetHref}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: targetHref,
                      label,
                      location: "treadmill_related",
                    }}
                    className={styles.relatedCard}
                  >
                    <span>{label}</span>
                    <span aria-hidden>→</span>
                  </TrackedLink>
                );
              })}
            </div>
          </section>
        </div>
      </div>
      <CalculatorPromo
        lang="en"
        toolId="running_pace_calculator"
        namespace="runningPaceCalculator.page.promo"
        variant="recording"
      />
    </div>
  );
}
