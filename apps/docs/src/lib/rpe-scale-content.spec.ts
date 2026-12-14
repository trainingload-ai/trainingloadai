import { readFileSync } from "node:fs";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import {
  optimizeSeoText,
  SEO_METADATA_LIMITS,
  seoDisplayUnits,
} from "./seo-metadata";
import { RPE_BORG_BANDS, RPE_VALUES } from "./rpe-scale";
import {
  getRpeScaleContent,
  RPE_SCALE_CONTENT_LOCALES,
  RPE_SCALE_PATH,
} from "./rpe-scale-content";

vi.mock("next-intl/server", () => ({
  getTranslations: ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) => {
    const path = new URL(
      `../../../../packages/messages/docs/${locale}.json`,
      import.meta.url,
    );
    const messages = JSON.parse(readFileSync(path, "utf8"));
    return Promise.resolve(createTranslator({ locale, namespace, messages }));
  },
}));

const PRESERVED_NON_EN_TDKS = {
  zh: {
    metadataTitle: "RPE 是什么？跑步 1–10 主观强度表 | Trainingload.ai",
    metadataDescription:
      "了解跑步 RPE 1–10 强度表、谈话测试，以及轻松跑、节奏跑、间歇和 5K 训练应该使用什么 RPE，并比较 RPE、配速与心率。",
    title: "RPE 是什么？看懂跑步 1–10 主观强度",
    subtitle:
      "弄清 RPE 3–4、5–6 和 7–9 应该是什么体感，学会用谈话测试校验强度，也理解为什么一份可靠计划不一定总要给出配速。",
  },
  "zh-hant": {
    metadataTitle: "RPE 是什麼？跑步 1–10 主觀強度表 | Trainingload.ai",
    metadataDescription:
      "了解跑步 RPE 1–10 強度表、談話測試，以及輕鬆跑、節奏跑、間歇與 5K 訓練應使用什麼 RPE，並比較 RPE、配速與心率。",
    title: "RPE 是什麼？看懂跑步 1–10 主觀強度",
    subtitle:
      "弄清 RPE 3–4、5–6 和 7–9 應有的體感，學會以談話測試校驗強度，也理解可靠計畫為何不一定總要給出配速。",
  },
  ja: {
    metadataTitle: "RPEとは？ランニングの1〜10運動強度表 | Trainingload.ai",
    metadataDescription:
      "ランニングのRPE 1〜10表とトークテストを使い、イージーラン、テンポ走、インターバル、5Kトレーニングの強度を理解します。",
    title: "RPEとは？ランニングの運動強度を1〜10で理解する",
    subtitle:
      "RPE 3〜4、5〜6、7〜9の体感、トークテストによる確認方法、そして信頼できる計画が必ずしもペース目標を必要としない理由を解説します。",
  },
  ko: {
    metadataTitle: "러닝 RPE 척도: 1–10 운동 자각도 강도표 | Trainingload.ai",
    metadataDescription:
      "러닝 RPE 1–10 척도와 대화 테스트를 활용해 이지런, 템포런, 인터벌, 5K 훈련 강도를 조절하세요. RPE를 페이스·심박수와 비교합니다.",
    title: "러닝 RPE 척도: 1부터 10까지 운동 강도 이해하기",
    subtitle:
      "RPE 3–4, 5–6, 7–9의 체감 강도를 익히고, 대화 테스트로 강도를 정확히 확인하며, 실용적인 훈련 계획이 항상 고정 페이스를 필요로 하지 않는 이유를 알아보세요.",
  },
  de: {
    metadataTitle: "RPE-Skala beim Laufen: 1–10 Belastungstabelle | Trainingload.ai",
    metadataDescription:
      "Nutze die 1–10 RPE-Skala und den Sprechtest für lockere Läufe, Tempoläufe, Intervalle und 5K-Training. Vergleiche RPE mit Pace und Herzfrequenz.",
    title: "RPE-Skala beim Laufen: Belastung von 1 bis 10 richtig einschätzen",
    subtitle:
      "Erfahre, wie sich RPE 3–4, 5–6 und 7–9 anfühlen sollten, wie der Sprechtest deine Intensität ehrlich hält und warum ein guter Plan nicht immer ein festes Pace-Ziel braucht.",
  },
  es: {
    metadataTitle: "Escala RPE para correr: tabla de esfuerzo 1–10 | Trainingload.ai",
    metadataDescription:
      "Usa la escala RPE 1–10 y la prueba del habla para guiar rodajes suaves, carreras de tempo, intervalos y planes de 5K. Compara el RPE con el ritmo y la frecuencia cardíaca.",
    title: "Escala RPE para correr: entiende el esfuerzo del 1 al 10",
    subtitle:
      "Aprende cómo deben sentirse RPE 3–4, 5–6 y 7–9, cómo la prueba del habla mantiene honesto el esfuerzo y por qué un buen plan no siempre necesita un ritmo objetivo.",
  },
  fr: {
    metadataTitle:
      "Échelle RPE en course à pied : tableau d'effort 1–10 | Trainingload.ai",
    metadataDescription:
      "Utilisez l'échelle RPE 1–10 et le test de la parole pour guider vos footings, sorties au seuil, fractionnés et plans 5 km. Comparez RPE, allure et fréquence cardiaque.",
    title: "Échelle RPE en course à pied : comprendre l'effort de 1 à 10",
    subtitle:
      "Découvrez ce que doivent représenter RPE 3–4, 5–6 et 7–9, comment le test de la parole garde l'effort juste et pourquoi un bon plan n'a pas toujours besoin d'une allure cible.",
  },
  "pt-BR": {
    metadataTitle:
      "Escala RPE na corrida: tabela de esforço 1–10 | Trainingload.ai",
    metadataDescription:
      "Use a escala RPE 1–10 e o teste da conversa para orientar treinos leves, tempo runs, intervalados e planos de 5K. Compare RPE com ritmo e frequência cardíaca.",
    title: "Escala RPE na corrida: entenda o esforço de 1 a 10",
    subtitle:
      "Saiba como RPE 3–4, 5–6 e 7–9 devem parecer, como o teste da conversa mantém o esforço honesto e por que um bom plano nem sempre precisa de um ritmo alvo.",
  },
  it: {
    metadataTitle:
      "Scala RPE per la corsa: tabella dello sforzo 1–10 | Trainingload.ai",
    metadataDescription:
      "Usa la scala RPE 1–10 e il talk test per guidare corse facili, tempo run, ripetute e preparazione 5K. Confronta RPE, passo e frequenza cardiaca.",
    title: "Scala RPE per la corsa: capire lo sforzo da 1 a 10",
    subtitle:
      "Scopri come devono risultare RPE 3–4, 5–6 e 7–9, come il talk test mantiene onesto lo sforzo e perché un piano efficace non ha sempre bisogno di un passo bersaglio.",
  },
} as const;

function readLocaleMessages(locale: string) {
  const path = new URL(
    `../../../../packages/messages/docs/${locale}.json`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(path, "utf8")) as {
    rpeScale: {
      content: Record<string, unknown>;
      calculator: {
        title: string;
        tiers: Record<string, string>;
        zones: Record<string, string>;
        levels: Record<string, { effort: string; talkTest: string; session: string }>;
      };
    };
  };
}

describe("RPE scale content", () => {
  it("owns one stable canonical route", () => {
    expect(RPE_SCALE_PATH).toBe("/rpe-scale");
  });

  it("upgrades EN TDK & H1 within SEO_METADATA_LIMITS with zero optimizeSeoText mutation", async () => {
    const en = await getRpeScaleContent("en");

    expect(en.metadataTitle).toBe(
      "RPE Scale & Meaning: 1–10 & Borg 6–20 Effort Chart + sRPE",
    );
    expect(en.metadataDescription).toBe(
      "What does RPE mean? RPE (Rate of Perceived Exertion) measures workout intensity from 1–10 or Borg 6–20. Use our RPE chart, HR zone map & Session RPE calculator.",
    );
    expect(en.title).toBe(
      "RPE Scale & Meaning: 1–10 and Borg 6–20 Effort Charts",
    );
    expect(en.meaningBoxLabel).toBe("RPE Meaning");
    expect(en.meaningBoxBody).toBe(
      "RPE stands for Rate of Perceived Exertion—a subjective scale (modified 1–10 or original Borg 6–20) used by runners, cyclists, and athletes to rate how hard a workout feels based on breathing, heart rate, and muscle fatigue.",
    );
    expect(en.chartImageAlt).toBe(
      "RPE scale chart comparing modified 1-10 RPE meaning, Borg 6-20 scale, heart rate zones, and talk test",
    );

    const titleUnits = seoDisplayUnits(en.metadataTitle);
    const descUnits = seoDisplayUnits(en.metadataDescription);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: en.metadataTitle,
      description: en.metadataDescription,
    });
    expect(optimized.title).toBe(en.metadataTitle);
    expect(optimized.description).toBe(en.metadataDescription);
  });

  it.each(Object.entries(PRESERVED_NON_EN_TDKS))(
    "preserves original non-EN TDK, H1, and subtitle 100%% unchanged for %s",
    async (locale, expected) => {
      const copy = await getRpeScaleContent(locale);
      expect(copy.metadataTitle).toBe(expected.metadataTitle);
      expect(copy.metadataDescription).toBe(expected.metadataDescription);
      expect(copy.title).toBe(expected.title);
      expect(copy.subtitle).toBe(expected.subtitle);
    },
  );

  it.each(RPE_SCALE_CONTENT_LOCALES)(
    "provides complete reviewed content, Borg 6–20 table, and sRPE calculator copy for %s",
    async (locale) => {
      const copy = await getRpeScaleContent(locale);
      const rowIds = copy.scaleRows.map((row) => row.id);

      expect(copy.title).toBeTruthy();
      if (locale !== "en") {
        expect(copy.metadataTitle).toContain("Trainingload.ai");
      }
      expect(copy.scaleRows).toHaveLength(6);
      expect(new Set(rowIds).size).toBe(rowIds.length);
      expect(rowIds).toContain("rpe-3-4");
      expect(copy.plans).toHaveLength(3);
      expect(copy.faq.length).toBeGreaterThanOrEqual(12);
      expect(copy.tocItems.some(([id]) => id === "srpe-calculator")).toBe(true);
      expect(copy.tocItems.some(([id]) => id === "borg-comparison")).toBe(true);
      expect(copy.tocItems.some(([id]) => id === "faq")).toBe(true);
      expect(copy.related.some(([, href]) => href === "/training-load")).toBe(
        true,
      );

      // New localized sections
      expect(copy.meaningBoxLabel.trim()).not.toBe("");
      expect(copy.meaningBoxBody.trim()).not.toBe("");
      expect(copy.borgSectionTitle.trim()).not.toBe("");
      expect(copy.borgHeaders).toHaveLength(6);
      expect(copy.borgRuleFormula).toContain("10");
      for (const band of RPE_BORG_BANDS) {
        expect(copy.borgBands[band.id].effort.trim()).not.toBe("");
        expect(copy.borgBands[band.id].session.trim()).not.toBe("");
        expect(copy.borgBands[band.id].talkTest.trim()).not.toBe("");
      }
      expect(copy.chartImageAlt.trim()).not.toBe("");
      expect(copy.toolLinks.heartRateZones.title.trim()).not.toBe("");
      expect(copy.toolLinks.zone2.title.trim()).not.toBe("");
      expect(copy.toolLinks.tss.title.trim()).not.toBe("");
      expect(copy.toolLinks.trainingLoad.title.trim()).not.toBe("");
      expect(copy.toolLinks.plan5k.title.trim()).not.toBe("");
      expect(copy.jsonLd.featureList.length).toBeGreaterThanOrEqual(4);

      // Client calculator messages
      const messages = readLocaleMessages(locale);
      const calc = messages.rpeScale.calculator;
      expect(calc.title.trim()).not.toBe("");
      for (const tier of ["recovery", "moderate", "hard", "very_high"]) {
        expect(calc.tiers[tier]?.trim()).not.toBe("");
      }
      for (const rpe of RPE_VALUES) {
        const level = calc.levels[`rpe${rpe}`];
        expect(level?.effort.trim()).not.toBe("");
        expect(level?.talkTest.trim()).not.toBe("");
        expect(level?.session.trim()).not.toBe("");
      }
    },
  );

  it("falls back to English for an unsupported locale", async () => {
    expect(await getRpeScaleContent("nl")).toEqual(await getRpeScaleContent("en"));
  });

  it("keeps every FAQ answer visible and schema-ready", async () => {
    for (const locale of RPE_SCALE_CONTENT_LOCALES) {
      const copy = await getRpeScaleContent(locale);
      for (const [question, answer] of copy.faq) {
        expect(question.length).toBeGreaterThan(8);
        expect(answer.length).toBeGreaterThan(24);
      }
    }
  });
});
