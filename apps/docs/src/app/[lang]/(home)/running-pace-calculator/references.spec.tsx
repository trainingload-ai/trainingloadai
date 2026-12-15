// @vitest-environment jsdom

import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import de from "@trainingloadai/messages/docs/de.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import zhHant from "@trainingloadai/messages/docs/zh-hant.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import request from "@/i18n/request";
import { selectClientMessages } from "@/lib/client-messages";
import { seoDisplayUnits } from "@/lib/seo-metadata";
import RacePage from "../race-time-predictor/page";
import PacePage, { generateMetadata } from "./page";
import PaceLayout from "./layout";

vi.mock("./education", () => ({ PaceEducation: () => null }));
vi.mock("../race-time-predictor/client", () => ({
  RaceTimePredictorClient: () => null,
}));
vi.mock("../race-time-predictor/promo", () => ({ RaceAppPromo: () => null }));

const dictionaries = { ja, "zh-hant": zhHant, zh, en, de };
type Lang = keyof typeof dictionaries;

async function renderPage(lang: Lang) {
  const params = Promise.resolve({ lang });
  const props = { params, searchParams: Promise.resolve({}) };
  const page = await PacePage(props);
  const layout = await PaceLayout({ params, children: page });
  const config = await request({
    locale: lang,
    requestLocale: Promise.resolve(lang),
  });
  const messages = selectClientMessages(
    config.messages!,
    layout.props.namespaces,
  );
  const html = renderToStaticMarkup(
    <NextIntlClientProvider messages={messages} locale={lang} timeZone="UTC">
      {page}
    </NextIntlClientProvider>,
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  const race = new DOMParser().parseFromString(
    renderToStaticMarkup(await RacePage(props)),
    "text/html",
  );
  const prefix = lang === "en" ? "" : `/${lang}`;
  const anchor = race.querySelector(
    `#related a[href="${prefix}/running-pace-calculator"]`,
  );
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  expect(scripts).toHaveLength(1);
  const graph = JSON.parse(scripts[0].textContent!)["@graph"];
  const faq = graph.filter(
    (node: { "@type": string }) => node["@type"] === "FAQPage",
  );
  expect(faq).toHaveLength(1);
  const questions = Array.from(
    doc.querySelectorAll("#faq summary"),
    (item) => item.textContent,
  );
  expect(questions).toHaveLength(34);
  expect(faq[0].mainEntity.map((item: { name: string }) => item.name)).toEqual(
    questions,
  );
  return {
    doc,
    questions,
    messages,
    anchor: anchor?.textContent,
    meta: await generateMetadata({ params }),
  };
}
const expected = [
  {
    lang: "ja",
    title:
      "マラソン ペース表・ペース計算【無料】フル・ハーフ1km何分・サブ4換算",
    description:
      "目標タイムから1kmペース・5km通過ラップ・時速(km/h)を瞬時に自動計算。フルマラソン サブ4(5:41/km)・サブ3(4:16/km)・ハーフ2時間(5:41/km)のペース早見表付き。登録不要・無料。",
    h1: "マラソン・ランニング ペース計算機＆ペース表（フル・ハーフ・時速換算）",
    subtitle:
      "距離・目標タイム・1kmペース・時速(km/h)を相互変換。フルマラソン（サブ3〜サブ5）やハーフマラソンのラップ通過タイム早見表も一目で確認できます。",
    anchor: "マラソン・ランニング ペース表＆計算機",
    targets:
      "フルマラソン・ハーフマラソン 目標タイム別ペース早見表（サブ3〜サブ5）",
    paces: "1kmペース ⇄ 時速(km/h)・5km/10km/ハーフ/フル完走タイム換算表",
    units: [67, 169],
  },
  {
    lang: "zh-hant",
    title: "配速換算・跑步配速計算機｜全馬半馬馬拉松配速表與時速對照（免費）",
    description:
      "免費跑步配速計算機與 Pacing 換算工具，輸入距離、時間或時速(km/h)立即算出幾分速。內建全馬破4(5:41/km)、半馬破2配速表與時速10公里=6分速對照，免註冊即用。",
    h1: "跑步配速計算機：馬拉松配速換算、幾分速與時速對照表",
    subtitle:
      "輸入距離、目標完賽時間或時速（km/h），即時換算每公里配速（幾分速 / Pacing）、分段過線時間與馬拉松目標配速表。",
    anchor: "全馬・半馬配速計算機與時速換算表",
    targets: "全馬・半馬目標完賽時間配速表（破3 / 破330 / 破4 / 半馬破2）",
    paces: "跑步配速（幾分速）⇄ 時速（km/h）與 5K / 10K / 半馬 / 全馬對照表",
    units: [64, 151],
  },
  {
    lang: "zh",
    title: "跑步配速计算器｜配速换算、马拉松全马/半马配速表与时速对照",
    description:
      "免费跑步配速计算器与配速换算工具，输入距离、用时或跑步机时速(km/h)秒算每公里配速。附全马破3(4:16/km)、破4(5:41/km)、半马破2与常用配速对照表。",
    h1: "跑步配速计算器：配速换算、马拉松配速表与时速对照",
    subtitle:
      "输入距离、目标完赛时间或跑步机时速（km/h），即时换算每公里配速、分段过线时间与马拉松全马/半马目标配速表。",
    anchor: "马拉松配速计算器与时速对照表",
    targets: "全马・半马常见目标成绩配速表（破3 / 破330 / 破4 / 半马破2）",
    paces: "每公里配速 ⇄ 跑步机时速（km/h）与 5K / 10K / 半马 / 全马完赛对照表",
    units: [57, 141],
  },
  {
    lang: "en",
    title: "Running Pace Calculator — Splits, Pace Band & km/mi",
    description:
      "Free running pace calculator for pace, time, or distance in km and miles. Build even or negative splits and print a custom race pace band—no sign-up needed.",
    h1: "Running Pace Calculator",
    subtitle:
      "Pick your target pace in min/km or min/mile to see estimated finish times from 1 km to the marathon, compare ±5s and ±10s splits, and print a race pace band.",
    anchor: "Calculate running pace from time and distance",
  },
  {
    lang: "de",
    title: "Pace Rechner — Marathon Pace & Lauftempo-Tabelle (km)",
    description:
      "Kostenloser Pace Rechner für Laufpace, Zeit und Distanz in km oder Meilen. Inkl. Marathon Pace Rechner, 5-km-, 10-km- & Halbmarathon-Tabelle ohne Konto.",
    h1: "Lauftempo-Rechner",
    subtitle:
      "Wähle links dein Zieltempo in min/km oder min/mi, sieh sofort alle Zielzeiten von 1 km bis zum Marathon mit ±5s/±10s-Vergleich und drucke ein Pace-Armband.",
    anchor: "Calculate running pace from time and distance",
  },
] as const;

it.each(expected)(
  "locks page copy, related anchor and visible FAQ order in $lang",
  async (spec) => {
    const { lang } = spec;
    const { doc, questions, messages, anchor, meta } = await renderPage(lang);
    const { page, metadata } = dictionaries[lang].runningPaceCalculator;
    expect(meta.title).toBe(spec.title);
    expect(meta.description).toBe(spec.description);
    expect(meta.keywords).toEqual(metadata.keywords);
    expect(meta.openGraph).toMatchObject({
      title: spec.title,
      description: spec.description,
    });
    expect(meta.robots).toMatchObject({ index: lang !== "de", follow: true });
    expect(doc.querySelector("h1")?.textContent).toBe(spec.h1);
    expect(doc.querySelector("h1 + p")?.textContent).toBe(spec.subtitle);
    expect(anchor).toBe(spec.anchor);
    const all = [
      ...page.faq,
      ...page.faqGroups.flatMap((group) => group.items),
    ].map((item) => item.question);
    expect(doc.querySelector("#pace-comparison table")).toBeTruthy();
    if (!("targets" in spec)) {
      expect(doc.querySelectorAll("table")).toHaveLength(1);
      expect(
        doc.querySelector("#pace-targets, #pace-equivalents, #pace-speed"),
      ).toBeNull();
      expect(questions).toEqual(all);
      return;
    }
    expect(messages.runningPaceCalculator).not.toHaveProperty("page.faq");
    expect(messages.runningPaceCalculator).not.toHaveProperty("page.faqGroups");
    expect([
      seoDisplayUnits(spec.title),
      seoDisplayUnits(spec.description),
    ]).toEqual(spec.units);
    expect([...questions].sort()).toEqual(all.sort());
    expect(questions.slice(0, 4)).toEqual([
      page.faqGroups[3].items[2].question,
      page.faqGroups[2].items[2].question,
      page.faq[3].question,
      page.faq[0].question,
    ]);
    for (const [id, title, count, columns] of [
      ["pace-targets", spec.targets, 12, 8],
      ["pace-equivalents", spec.paces, 19, 6],
    ] as const) {
      expect(doc.querySelector(`h2#${id}`)?.textContent).toBe(title);
      const table = doc.querySelector(
        `[role=region][tabindex="0"][aria-labelledby="${id}"] table`,
      )!;
      expect(table.querySelectorAll("thead th[scope=col]")).toHaveLength(
        columns,
      );
      expect(
        table.querySelectorAll("tbody th[scope=row] button[aria-label]"),
      ).toHaveLength(count);
      for (const row of table.querySelectorAll("tbody tr"))
        expect(row.children).toHaveLength(columns);
    }
    expect(doc.querySelectorAll("table")).toHaveLength(3);
    expect(
      doc.querySelector('[aria-labelledby="pace-targets"] tbody tr:last-child')
        ?.textContent,
    ).toContain("—".repeat(2));
  },
);
