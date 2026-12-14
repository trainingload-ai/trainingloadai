import { describe, expect, it } from "vitest";
import { SEO_INDEXED_LANGUAGES } from "@/lib/i18n";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import zhHant from "@trainingloadai/messages/docs/zh-hant.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import de from "@trainingloadai/messages/docs/de.json";
import es from "@trainingloadai/messages/docs/es.json";
import fr from "@trainingloadai/messages/docs/fr.json";
import itMsg from "@trainingloadai/messages/docs/it.json";
import ko from "@trainingloadai/messages/docs/ko.json";
import ptBR from "@trainingloadai/messages/docs/pt-BR.json";

const messages = {
  en,
  de,
  fr,
  es,
  "pt-BR": ptBR,
  it: itMsg,
  ko,
  ja,
  zh,
  "zh-hant": zhHant,
} as const;

const LOCKED_DESCRIPTION =
  "Calculate your cycling FTP from a 20-minute test, ramp test, 8-minute test, or eFTP PR effort. Get instant Coggan 7 power zones, W/kg score & training targets.";

describe("FTP calculator messages", () => {
  it("provides title, FAQ, protocols, and categories for every indexed locale", () => {
    for (const lang of SEO_INDEXED_LANGUAGES) {
      const copy = messages[lang].estimateCp;
      expect(copy.metadata.title.length).toBeGreaterThan(10);
      expect(copy.metadata.description.length).toBeGreaterThan(40);
      expect(copy.metadata.keywords.length).toBeGreaterThan(2);
      expect(copy.page.faq.length).toBeGreaterThanOrEqual(13);
      for (const item of copy.page.faq) {
        expect(item.question.trim()).not.toBe("");
        expect(item.answer.trim()).not.toBe("");
        expect(item.answer).not.toMatch(/tens of thousands/i);
      }
      expect(copy.page.sections.protocols.rows).toHaveLength(5);
      expect(copy.page.sections.eftp.title.trim()).not.toBe("");
      expect(copy.page.sections.eftp.paragraphs.length).toBeGreaterThanOrEqual(2);
      expect(copy.page.sections.eftp.links.intervalsGuide.trim()).not.toBe("");
      expect(copy.page.sections.eftp.links.estimatorFeature.trim()).not.toBe("");
      expect(copy.page.eftp.tab.trim()).not.toBe("");
      expect(copy.page.eftp.cpCta.trim()).not.toBe("");
      expect(copy.page.sections.protocols.details).toHaveLength(4);
      expect(copy.page.sections.levels.rows).toHaveLength(4);
      expect(copy.page.sections.levels.source).toContain("Trainingload.ai");
      expect(copy.page.sections.protocols.groups.curve.details).toHaveLength(3);
      expect(copy.page.sections.categories.sourceLink.trim()).not.toBe("");
      expect(
        copy.page.sections.categories.names.superior.length,
      ).toBeGreaterThan(1);
      expect(copy.page.sections.categories.title.trim()).not.toBe("");
      expect(copy.page.promo.steps).toHaveLength(3);
      expect(copy.page.promo.benefits).toHaveLength(3);
      expect(copy.page.promo.cta.button.length).toBeGreaterThan(1);
      expect(copy.page.promo.cta.trust.length).toBeGreaterThan(8);
      expect(copy.page.promo.collage.phoneAlt.length).toBeGreaterThan(8);
      expect(copy.page.promo.collage.webAlt.length).toBeGreaterThan(8);
      expect(
        `${copy.page.promo.collage.phoneAlt} ${copy.page.promo.collage.webAlt}`,
      ).not.toMatch(/★|reviews|4\.8|unlock my results/i);
      expect(copy.page.manual.tablist.length).toBeGreaterThan(2);
      expect(copy.page.manual.unitsMetric.length).toBeGreaterThan(1);
      expect(copy.page.manual.unitsImperial.length).toBeGreaterThan(1);
      expect(copy.page.manual.weightLabelLb.length).toBeGreaterThan(4);
      expect(copy.page.fields.weightLb.length).toBeGreaterThan(4);
      expect(copy.page.manual.invalidWeightLb.length).toBeGreaterThan(8);
      expect(copy.page.fileOption.tab.length).toBeGreaterThan(1);
      expect(copy.page.manual.protocols["20MIN"].length).toBeGreaterThan(4);
      expect(copy.page.manual.protocols.RAMP.length).toBeGreaterThan(4);
      expect(copy.page.manual.protocols["2X8"].length).toBeGreaterThan(4);
      expect(copy.page.manual.protocols["60MIN"].length).toBeGreaterThan(4);
      expect(copy.page.fieldResult.print.length).toBeGreaterThan(0);
      expect(copy.page.fieldResult.copyLink.length).toBeGreaterThan(0);
      expect(copy.page.links.powerZones.length).toBeGreaterThan(4);
      expect(copy.page.links.criticalPower.length).toBeGreaterThan(4);
      expect(copy.page.links.lactate.length).toBeGreaterThan(4);
      expect(new Set(copy.page.faq.map((item) => item.question)).size).toBe(
        copy.page.faq.length,
      );
      expect(copy.page.title.length).toBeGreaterThan(4);
      expect(copy.page.subtitle.trim()).not.toBe("");
      expect(copy.page.heroProduct.title.trim()).not.toBe("");
      expect(copy.page.heroProduct.body).toMatch(/iPhone/);
      expect(copy.page.heroProduct.body).not.toMatch(/Apple Watch/);
      expect(copy.page.proof).toHaveLength(3);
      expect(copy.page.proof.join(" ")).not.toMatch(
        /★|reviews|4\.8|unlock my results/i,
      );
      for (const detail of copy.page.sections.protocols.details) {
        expect(detail.formula.length).toBeGreaterThan(8);
        expect(detail.method.length).toBeGreaterThan(8);
        expect(detail.basis.length).toBeGreaterThan(8);
        expect(detail.limits.length).toBeGreaterThan(8);
      }
    }
  });

  it("locks the English title, H1, and meta description", () => {
    expect(en.estimateCp.metadata.title).toBe(
      "FTP Calculator — Calculate Cycling FTP, eFTP & Power Zones",
    );
    expect(en.estimateCp.page.title).toBe(
      "FTP Calculator: Calculate Cycling FTP, eFTP & 7 Power Zones",
    );
    expect(en.estimateCp.page.title).not.toMatch(/^Free\b/);
    expect(en.estimateCp.page.title).not.toMatch(/^Cycling\b/);
    expect(en.estimateCp.metadata.description).toBe(LOCKED_DESCRIPTION);
    expect(en.estimateCp.metadata.openGraph.title).toBe(
      en.estimateCp.metadata.title,
    );
    expect(en.estimateCp.metadata.openGraph.description).toBe(
      LOCKED_DESCRIPTION,
    );
    expect(en.estimateCp.metadata.title).not.toMatch(/critical power/i);
    expect(en.estimateCp.page.title).not.toMatch(/critical power/i);
    expect(en.estimateCp.metadata.keywords).toEqual(
      expect.arrayContaining([
        "ftp calculator",
        "calculate ftp",
        "what is eftp",
        "20 minute ftp test",
        "ramp ftp test",
      ]),
    );
    expect(en.estimateCp.metadata.keywords.join(" ")).not.toMatch(
      /critical power/i,
    );
    const questions = en.estimateCp.page.faq
      .map((item) => item.question)
      .join("\n");
    expect(questions).toMatch(/What is FTP/);
    expect(questions).toMatch(/What is a good FTP\?/);
    expect(questions).toMatch(/good power-to-weight/i);
    expect(questions).toMatch(/How do FTP power zones work\?/);
    expect(questions).toMatch(/without a 20-minute test/i);
    expect(questions).toMatch(/difference between FTP and eFTP/i);
    expect(
      en.estimateCp.page.faq.map((item) => item.answer).join("\n"),
    ).toMatch(/76–90%/);
    expect(questions).toMatch(/typing a test and uploading a ride file/i);
    expect(questions).toMatch(/read the result card/i);
    expect(questions).toMatch(/open power zones/i);
    expect(questions).toMatch(/field-test protocol/i);
    expect(questions).toMatch(/running power in this cycling FTP calculator/i);
    expect(questions).toMatch(/indoor test/i);
    expect(questions).toMatch(/limitations/i);
    expect(en.estimateCp.page.sections.protocols.title).toBe(
      "How to Calculate FTP: All 5 Testing Formulas Compared",
    );
    expect(
      en.estimateCp.page.sections.protocols.rows.map((row) => row.protocol),
    ).toEqual([
      "20-Minute Test",
      "Ramp Test (MAP)",
      "2 × 8-Minute Test",
      "60-Minute Time Trial",
      "eFTP (Estimated FTP)",
    ]);
    expect(en.estimateCp.page.sections.eftp.title).toBe(
      "What Is eFTP? (And How It Differs From Tested FTP)",
    );
    expect(
      en.estimateCp.page.sections.protocols.details.map((detail) => detail.id),
    ).toEqual(["20MIN", "RAMP", "2X8", "60MIN"]);
    expect(en.estimateCp.page.sections.categories.title).toBe(
      "FTP chart by cycling category (W/kg)",
    );
    expect(zh.estimateCp.page.sections.categories.title).toBe(
      "FTP 功体比参考表",
    );
    expect(
      en.estimateCp.page.sections.protocols.groups.curve.details.map(
        (detail) => detail.id,
      ),
    ).toEqual(["three_nine", "thirty_min", "ten_km"]);
    expect(en.estimateCp.page.promo.title).not.toMatch(/AI FTP Detection/i);
    expect(en.estimateCp.page.sections.categories.names).toEqual({
      untrained: "Untrained",
      fair: "Fair",
      good: "Good",
      excellent: "Excellent",
      superior: "Superior",
    });
  });

  it("locks locale H1s for the FTP calculator", () => {
    expect(zh.estimateCp.page.title).toBe("FTP 计算器");
    expect(zh.estimateCp.metadata.title).toContain("FTP 计算器");
    expect(ja.estimateCp.page.title).toBe("FTP計算機");
    expect(ja.estimateCp.metadata.title).toContain("FTP計算機");
    expect(zhHant.estimateCp.page.title).toBe("FTP 計算器");
    expect(zhHant.estimateCp.metadata.title).toContain("FTP 計算機");
  });

  it("does not collapse indexed-locale titles to the English string", () => {
    const titles = SEO_INDEXED_LANGUAGES.map(
      (lang) => messages[lang].estimateCp.metadata.title,
    );
    expect(new Set(titles).size).toBe(SEO_INDEXED_LANGUAGES.length);
  });

  it("provides localized eFTP tab, 5-formula table, What Is eFTP section, and PAA FAQs in all 10 locales", () => {
    for (const copy of Object.values(messages)) {
      const page = copy.estimateCp.page;
      expect(page.boardTitle.trim()).not.toBe("");
      expect(page.ui.jump.eftp.trim()).not.toBe("");
      expect(page.sections.protocols.rows).toHaveLength(5);
      expect(page.sections.eftp.title.trim()).not.toBe("");
      expect(page.sections.eftp.paragraphs.length).toBeGreaterThanOrEqual(2);
      expect(page.sections.eftp.links.intervalsGuide.trim()).not.toBe("");
      expect(page.sections.eftp.links.estimatorFeature.trim()).not.toBe("");
      expect(page.eftp.tab.trim()).not.toBe("");
      expect(page.eftp.modes.single.trim()).not.toBe("");
      expect(page.eftp.modes.twoPoint.trim()).not.toBe("");
      expect(page.eftp.cpCta.trim()).not.toBe("");
      expect(page.eftp.errors.duration_order.trim()).not.toBe("");
      expect(page.eftp.errors.power_order.trim()).not.toBe("");
      expect(page.eftp.errors.non_positive_cp.trim()).not.toBe("");
      expect(page.faq.length).toBeGreaterThanOrEqual(13);
    }
  });
});
