// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { RunningStandards } from "./RunningStandards";

vi.mock("@/lib/analytics", () => ({ trackMarketingEvent: vi.fn() }));

function wrap(ui: React.ReactElement) {
  return (
    <NextIntlClientProvider
      locale="en"
      messages={{ runningStandards: en.runningStandards }}
    >
      {ui}
    </NextIntlClientProvider>
  );
}

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("<RunningStandards />", () => {
  it("renders default Male / 30 / 07:30 profile and both full 12-row SSR tables", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="1-mile" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("0:52 away from Intermediate (6:38)");
    expect(
      doc.querySelector('[data-testid="age-graded-score"]')?.textContent,
    ).toBe("49.6%");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("37.7");

    const predictionsText =
      doc.querySelector('[data-testid="riegel-predictions"]')?.textContent ??
      "";
    expect(predictionsText).toContain("24:56");
    expect(predictionsText).toContain("52:00");
    expect(predictionsText).toContain("1:54:44");
    expect(predictionsText).toContain("3:59:13");

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);

    const activeMaleRow = doc.querySelector(
      'table[data-gender-table="male"] tbody tr[data-active-age="true"]',
    );
    expect(activeMaleRow?.getAttribute("data-age-row")).toBe("30");

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-mile-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average 1-mile running time chart by age and gender from beginner to elite",
    );
    expect(chartImg?.getAttribute("loading")).toBe("lazy");
    expect(chartImg?.getAttribute("fetchpriority")).toBeNull();
  });

  it("updates tier, highlighted table row, and blur-gated aria-invalid errors interactively", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(wrap(<RunningStandards distanceId="1-mile" />));
      });

      const ageInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-age"]',
      )!;
      const timeInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;

      // Initial aria-invalid is explicitly false with no error element referenced
      expect(ageInput.getAttribute("aria-invalid")).toBe("false");
      expect(timeInput.getAttribute("aria-invalid")).toBe("false");
      expect(timeInput.getAttribute("aria-describedby")).not.toContain("error");

      // Switch gender to Female -> 07:30 at age 30 is Intermediate -> Advanced
      const femaleBtn = [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-slot="tool-choice-group"] button',
        ),
      ].find((btn) => btn.textContent?.includes("Female"))!;
      await act(async () => femaleBtn.click());

      expect(
        container.querySelector('[data-testid="tier-summary"]')?.textContent,
      ).toBe("Intermediate → Advanced");
      expect(
        container
          .querySelector(
            'table[data-gender-table="female"] tbody tr[data-active-age="true"]',
          )
          ?.getAttribute("data-age-row"),
      ).toBe("30");

      // Update age to 50 -> highlights row 50
      await act(async () => {
        setInputValue(ageInput, "50");
      });
      expect(
        container
          .querySelector(
            'table[data-gender-table="female"] tbody tr[data-active-age="true"]',
          )
          ?.getAttribute("data-age-row"),
      ).toBe("50");

      // Typing invalid time does NOT show aria-invalid before blur
      const expectedTimeErrorId = timeInput.id.replace(/-time$/, "-time-error");
      await act(async () => {
        setInputValue(timeInput, "99:99");
      });
      expect(timeInput.getAttribute("aria-invalid")).toBe("false");
      expect(document.getElementById(expectedTimeErrorId)).toBeNull();

      // Blurring invalid time sets aria-invalid="true" and renders matching error element referenced by aria-describedby
      await act(async () => {
        timeInput.focus();
        timeInput.blur();
      });
      expect(timeInput.getAttribute("aria-invalid")).toBe("true");
      const describedIds = (timeInput.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .filter(Boolean);
      const errorId = describedIds.find((id) => id.endsWith("-time-error"));
      expect(errorId).toBe(expectedTimeErrorId);
      const errorEl = document.getElementById(errorId!);
      expect(errorEl).not.toBeNull();
      expect(errorEl?.textContent).toContain("Error:");

      // Correcting to a valid time clears aria-invalid and error immediately
      await act(async () => {
        setInputValue(timeInput, "06:00");
      });
      expect(timeInput.getAttribute("aria-invalid")).toBe("false");
      expect(document.getElementById(errorId!)).toBeNull();
      expect(
        container.querySelector('[data-testid="tier-summary"]')?.textContent,
      ).toBe("Elite");

      // Blur-gated validation on Age input too
      const expectedAgeErrorId = ageInput.id.replace(/-age$/, "-age-error");
      await act(async () => {
        setInputValue(ageInput, "10");
      });
      expect(ageInput.getAttribute("aria-invalid")).toBe("false");
      expect(document.getElementById(expectedAgeErrorId)).toBeNull();

      await act(async () => {
        ageInput.focus();
        ageInput.blur();
      });
      expect(ageInput.getAttribute("aria-invalid")).toBe("true");
      expect(ageInput.getAttribute("aria-describedby")).toContain(
        expectedAgeErrorId,
      );
      expect(document.getElementById(expectedAgeErrorId)?.textContent).toContain(
        "Error:",
      );

      await act(async () => {
        setInputValue(ageInput, "35");
      });
      expect(ageInput.getAttribute("aria-invalid")).toBe("false");
      expect(document.getElementById(expectedAgeErrorId)).toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("formats English percentile ordinals properly for 1st/2nd/3rd and teen edge cases", () => {
    const cases: Array<[number, string]> = [
      [1, "1st percentile"],
      [2, "2nd percentile"],
      [3, "3rd percentile"],
      [4, "4th percentile"],
      [11, "11th percentile"],
      [12, "12th percentile"],
      [13, "13th percentile"],
      [21, "21st percentile"],
      [22, "22nd percentile"],
      [23, "23rd percentile"],
      [45, "45th percentile"],
      [81, "81st percentile"],
      [99, "99th percentile"],
    ];

    function OrdinalProbe({ value }: { value: number }) {
      const t = useTranslations("runningStandards.common");
      return <span>{t("percentileValue", { percentile: value })}</span>;
    }

    for (const [value, expected] of cases) {
      const html = renderToStaticMarkup(wrap(<OrdinalProbe value={value} />));
      expect(html).toBe(`<span>${expected}</span>`);
    }
  });

  it("renders default 10K Male / 30 / 50:00 profile, pace, 3 Riegel targets, HH:MM:SS tables, and 10K CTAs", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="10k" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("1:32 away from Intermediate (48:28)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("5:00/km");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("8:03/mi");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("40.0");

    const predictionLabels = [
      ...doc.querySelectorAll('[data-testid="riegel-predictions"] dt'),
    ].map((el) => el.textContent);
    expect(predictionLabels).toEqual(["5K", "Half Marathon", "Marathon"]);

    const predictionsText =
      doc.querySelector('[data-testid="riegel-predictions"]')?.textContent ??
      "";
    expect(predictionsText).toContain("23:59");
    expect(predictionsText).toContain("1:50:19");
    expect(predictionsText).toContain("3:50:01");

    const ctaHrefs = [...doc.querySelectorAll("#result a")].map((el) =>
      el.getAttribute("href"),
    );
    expect(ctaHrefs).toEqual([
      "/vdot-calculator?d=10000&t=3000&unit=km",
      "/race-time-predictor?mode=race&race=10k&unit=km&m=50&s=0",
      "/pace-charts/10k",
    ]);

    const maleTableText =
      doc.querySelector('table[data-gender-table="male"]')?.textContent ?? "";
    const femaleTableText =
      doc.querySelector('table[data-gender-table="female"]')?.textContent ?? "";
    expect(maleTableText).toContain("1:05:16");
    expect(maleTableText).toContain("48:28");
    expect(maleTableText).toContain("37:00");
    expect(femaleTableText).toContain("1:15:40");
    expect(femaleTableText).toContain("1:05:06");
    expect(femaleTableText).toContain("56:14");
    expect(femaleTableText).toContain("1:42:54");

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-10k-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average 10K running time chart by age and gender from beginner to elite",
    );
    expect(chartImg?.getAttribute("loading")).toBe("lazy");
    expect(chartImg?.getAttribute("fetchpriority")).toBeNull();
  });

  it("handles interactive HH:MM:SS input for 10K standards", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(wrap(<RunningStandards distanceId="10k" />));
      });

      const timeInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;
      expect(timeInput.value).toBe("50:00");

      await act(async () => {
        setInputValue(timeInput, "1:05:16");
      });

      expect(
        container.querySelector('[data-testid="tier-summary"]')?.textContent,
      ).toBe("Beginner → Novice");
      expect(
        container.querySelector('[data-testid="average-pace"]')?.textContent,
      ).toBe("6:32/km");
      expect(
        container.querySelector('[data-testid="average-pace-secondary"]')
          ?.textContent,
      ).toBe("10:30/mi");

      const predictorLink = [...container.querySelectorAll("#result a")].find(
        (el) => el.getAttribute("href")?.startsWith("/race-time-predictor"),
      );
      expect(predictorLink?.getAttribute("href")).toBe(
        "/race-time-predictor?mode=race&race=10k&unit=km&h=1&m=5&s=16",
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("renders default Male / 30 / 25:00 5K profile with live pace, VDOT, Riegel predictions, and 4 parameterized CTAs", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="5k" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("2:19 away from Intermediate (22:41)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("5:00/km");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("8:03/mi");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("38.3");

    const predictionsText =
      doc.querySelector('[data-testid="riegel-predictions"]')?.textContent ??
      "";
    expect(predictionsText).toContain("52:07");
    expect(predictionsText).toContain("1:55:00");
    expect(predictionsText).toContain("3:59:47");
    expect(
      doc.querySelectorAll('[data-testid="riegel-predictions"] dt'),
    ).toHaveLength(3);

    expect(
      doc.querySelector('[data-testid="cta-pace-chart"]')?.getAttribute("href"),
    ).toBe("/pace-charts/5k?target=1361");
    expect(
      doc
        .querySelector('[data-testid="cta-training-plan"]')
        ?.getAttribute("href"),
    ).toBe("/5k-training-plan?source=running-times-5k&tier=novice&target=1361");
    expect(
      doc.querySelector('[data-testid="cta-vdot"]')?.getAttribute("href"),
    ).toBe("/vdot-calculator?d=5000&t=1500&unit=km");
    expect(
      doc.querySelector('[data-testid="cta-predictor"]')?.getAttribute("href"),
    ).toBe("/race-time-predictor?mode=race&race=5k&unit=km&m=25&s=0");

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-5k-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average 5K run time chart by age and gender from beginner to elite",
    );
    expect(chartImg?.getAttribute("loading")).toBe("lazy");
    expect(chartImg?.getAttribute("fetchpriority")).toBeNull();
    expect(doc.querySelector('[data-testid="bq-gap-card"]')).toBeNull();
  });

  it("renders default marathon Male / 35 / 3:55:00 profile with BQ 2026 gap, 13-row 18-75+ tables, and chart", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="marathon" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("12:21 away from Intermediate (3:42:39)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("5:34/km");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("8:58/mi");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("38.9");

    const bqCard = doc.querySelector('[data-testid="bq-gap-card"]');
    expect(bqCard?.getAttribute("data-bq-status")).toBe("off");
    expect(
      doc.querySelector('[data-testid="bq-gap-value"]')?.textContent,
    ).toBe("55:00 off 3:00:00 standard");
    expect(
      doc.querySelector('[data-testid="bq-cutoff-note"]')?.textContent,
    ).toContain("cut-off buffer");

    const predictionLabels = [
      ...doc.querySelectorAll('[data-testid="riegel-predictions"] dt'),
    ].map((el) => el.textContent);
    expect(predictionLabels).toEqual(["5K", "10K", "Half Marathon"]);

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(13);
    expect(femaleRows).toHaveLength(13);
    expect(maleRows[0].getAttribute("data-age-row")).toBe("18");
    expect(maleRows[12].getAttribute("data-age-row")).toBe("75");
    expect(
      doc
        .querySelector(
          'table[data-gender-table="male"] tbody tr[data-active-age="true"]',
        )
        ?.getAttribute("data-age-row"),
    ).toBe("35");

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-marathon-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average marathon finish time chart by age and gender from beginner to elite",
    );
  });

  it.each([
    ["en", "th percentile"],
    ["ja", "パーセンタイル"],
  ])(
    "preserves the full %s percentile with separate number and suffix",
    (lang, suffix) => {
      const { runningStandards } = lang === "ja" ? ja : en;
      const html = renderToStaticMarkup(
        <NextIntlClientProvider locale={lang} messages={{ runningStandards }}>
          <RunningStandards distanceId="marathon" lang={lang} />
        </NextIntlClientProvider>,
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      const value = doc.querySelector('[data-testid="peer-percentile"]')!;
      expect(value.textContent).toBe(`54${suffix}`);
      expect([...value.children].map((part) => part.textContent)).toEqual([
        "54",
        suffix,
      ]);
    },
  );

  it("keeps JA running standards metric-only and omits EN-only pace-chart CTAs on 5k/10k/half-marathon", () => {
    for (const distanceId of ["5k", "10k", "half-marathon"] as const) {
      const html = renderToStaticMarkup(
        <NextIntlClientProvider
          locale="ja"
          messages={{ runningStandards: ja.runningStandards }}
        >
          <RunningStandards distanceId={distanceId} lang="ja" />
        </NextIntlClientProvider>,
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelector('[data-testid="average-pace"]')?.textContent).toMatch(
        /\/km$/,
      );
      expect(doc.querySelector('[data-testid="average-pace-secondary"]')).toBeNull();
      expect(doc.querySelector('[data-testid="cta-pace-chart"]')).toBeNull();
      expect(
        doc.querySelector('[data-testid="cta-vdot"]')?.getAttribute("href"),
      ).toMatch(/^\/ja\/vdot-calculator\?/);
      expect(
        doc.querySelector('[data-testid="cta-predictor"]')?.getAttribute("href"),
      ).toMatch(/^\/ja\/race-time-predictor\?/);
      const expectedChart = `/images/charts/average-${distanceId}-time-by-age-chart-ja.png`;
      expect(
        decodeURIComponent(doc.querySelector("img")?.getAttribute("src") ?? ""),
      ).toContain(expectedChart);
      expect(
        doc.querySelector("a[download]")?.getAttribute("href"),
      ).toBe(expectedChart);
    }

    const marathonJaHtml = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="ja"
        messages={{ runningStandards: ja.runningStandards }}
      >
        <RunningStandards distanceId="marathon" lang="ja" />
      </NextIntlClientProvider>,
    );
    const marathonJaDoc = new DOMParser().parseFromString(
      marathonJaHtml,
      "text/html",
    );
    expect(
      decodeURIComponent(
        marathonJaDoc.querySelector("img")?.getAttribute("src") ?? "",
      ),
    ).toContain("/images/charts/average-marathon-time-by-age-chart-ja.png");
    expect(
      marathonJaDoc.querySelector("a[download]")?.getAttribute("href"),
    ).toBe("/images/charts/average-marathon-time-by-age-chart-ja.png");
  });

  it("shows five age-specific cutoffs and fills the spectrum from building base to elite", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(wrap(<RunningStandards distanceId="marathon" />)),
      );
      const spectrum = container.querySelector(
        '[data-testid="tier-spectrum"]',
      )!;
      expect(spectrum.getAttribute("aria-hidden")).toBe("true");
      expect([...spectrum.children].map((tier) => tier.textContent)).toEqual([
        "Beginner5:12:01",
        "Novice4:22:30",
        "Intermediate3:42:39",
        "Advanced3:11:31",
        "Elite2:47:42",
      ]);
      const fills = () =>
        [...spectrum.querySelectorAll("progress")].map((bar) => bar.value);
      const time = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;
      expect(fills()).toEqual([100, 69, 0, 0, 0]);
      await act(async () => setInputValue(time, "6:00:00"));
      expect(fills()).toEqual([56, 0, 0, 0, 0]);
      await act(async () => setInputValue(time, "3:42:40"));
      expect(fills()).toEqual([100, 94, 0, 0, 0]);
      await act(async () => setInputValue(time, "3:42:39"));
      expect(fills()).toEqual([100, 100, 18, 0, 0]);
      await act(async () => setInputValue(time, "2:47:42"));
      expect(fills()).toEqual([100, 100, 100, 100, 100]);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("steps marathon age across a tier and table bracket and stops at 18 and 80", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(wrap(<RunningStandards distanceId="marathon" />)),
      );
      const age = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-age"]',
      )!;
      const time = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;
      const less = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Age -1"]',
      )!;
      const more = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Age \\+1"]',
      )!;
      const activeAge = () =>
        container
          .querySelector('[data-active-age="true"]')
          ?.getAttribute("data-age-row");
      const tier = () =>
        container.querySelector('[data-testid="tier-summary"]')?.textContent;

      expect(container.querySelector('input[type="range"]')).toBeNull();
      expect(time.placeholder).toBe("3:55:00");
      await act(async () => {
        setInputValue(age, "37");
        setInputValue(time, "3:45:00");
      });
      await act(async () => more.click());
      expect(age.value).toBe("38");
      expect(activeAge()).toBe("40");
      expect(tier()).toBe("Intermediate → Advanced");
      await act(async () => less.click());
      expect(age.value).toBe("37");
      expect(activeAge()).toBe("35");
      expect(tier()).toBe("Novice → Intermediate");

      await act(async () => setInputValue(age, "19"));
      await act(async () => less.click());
      expect(less.disabled).toBe(true);
      await act(async () => less.click());
      expect(age.value).toBe("18");
      await act(async () => setInputValue(age, "79"));
      await act(async () => more.click());
      expect(more.disabled).toBe(true);
      await act(async () => more.click());
      expect(age.value).toBe("80");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("updates marathon BQ 2026 gap interactively for under-standard times, gender/age switches, and age < 18 errors", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(wrap(<RunningStandards distanceId="marathon" />));
      });

      const ageInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-age"]',
      )!;
      const timeInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;

      // Faster than 3:00:00 BQ standard for Male 35 -> shows under-standard margin
      await act(async () => {
        setInputValue(timeInput, "2:54:30");
      });
      expect(
        container
          .querySelector('[data-testid="bq-gap-card"]')
          ?.getAttribute("data-bq-status"),
      ).toBe("under");
      expect(
        container.querySelector('[data-testid="bq-gap-value"]')?.textContent,
      ).toBe("5:30 under 3:00:00 standard");

      // Switch to Female & age 50 (BQ standard 3:50:00) with 4:02:15 -> 12:15 off 3:50:00
      const femaleBtn = [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-slot="tool-choice-group"] button',
        ),
      ].find((btn) => btn.textContent?.includes("Female"))!;
      await act(async () => {
        femaleBtn.click();
        setInputValue(ageInput, "50");
        setInputValue(timeInput, "4:02:15");
      });
      expect(
        container
          .querySelector('[data-testid="bq-gap-card"]')
          ?.getAttribute("data-bq-status"),
      ).toBe("off");
      expect(
        container.querySelector('[data-testid="bq-gap-value"]')?.textContent,
      ).toBe("12:15 off 3:50:00 standard");

      // Under-18 age triggers blur-gated error on marathon
      await act(async () => {
        setInputValue(ageInput, "17");
      });
      await act(async () => {
        ageInput.focus();
        ageInput.blur();
      });
      expect(ageInput.getAttribute("aria-invalid")).toBe("true");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("renders default Male / 30 / 1:55:00 half marathon profile, 12-row 18-70+ tables, and 4 CTAs", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="half-marathon" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("9:12 away from Intermediate (1:45:48)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("5:27/km");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("8:46/mi");
    expect(
      doc.querySelector('[data-testid="age-graded-score"]')?.textContent,
    ).toBe("50.0%");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("38.3");

    const predictionLabels = [
      ...doc.querySelectorAll('[data-testid="riegel-predictions"] dt'),
    ].map((el) => el.textContent);
    expect(predictionLabels).toEqual(["5K", "10K", "Marathon"]);

    const predictionsText =
      doc.querySelector('[data-testid="riegel-predictions"]')?.textContent ??
      "";
    expect(predictionsText).toContain("25:00");
    expect(predictionsText).toContain("52:07");
    expect(predictionsText).toContain("3:59:46");

    expect(
      doc.querySelector('[data-testid="cta-vdot"]')?.getAttribute("href"),
    ).toBe("/vdot-calculator?d=21097.5&t=6900&unit=km");
    expect(
      doc.querySelector('[data-testid="cta-predictor"]')?.getAttribute("href"),
    ).toBe("/race-time-predictor?mode=race&race=half&unit=km&h=1&m=55&s=0");
    expect(
      doc.querySelector('[data-testid="cta-pace-chart"]')?.getAttribute("href"),
    ).toBe("/pace-charts/half-marathon");
    expect(
      doc
        .querySelector('[data-testid="cta-training-plan"]')
        ?.getAttribute("href"),
    ).toBe(
      "/half-marathon-training-plan?source=running-times-half-marathon&tier=novice&target=6348",
    );

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);
    expect(maleRows[0].getAttribute("data-age-row")).toBe("18");
    expect(maleRows[11].getAttribute("data-age-row")).toBe("70");
    expect(
      doc
        .querySelector(
          'table[data-gender-table="male"] tbody tr[data-active-age="true"]',
        )
        ?.getAttribute("data-age-row"),
    ).toBe("30");

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-half-marathon-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average half marathon time chart by age and gender from beginner to elite",
    );
    expect(chartImg?.getAttribute("loading")).toBe("lazy");
    expect(chartImg?.getAttribute("fetchpriority")).toBeNull();
  });

  it("handles interactive H:MM:SS input and gender switching for half marathon standards", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(wrap(<RunningStandards distanceId="half-marathon" />));
      });

      const timeInput = container.querySelector<HTMLInputElement>(
        'input[name="running-standards-time"]',
      )!;
      expect(timeInput.value).toBe("1:55:00");

      // Switch to Female -> 1:55:00 at age 30 is Intermediate -> Advanced (beats 2:02:58)
      const femaleBtn = [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-slot="tool-choice-group"] button',
        ),
      ].find((btn) => btn.textContent?.includes("Female"))!;
      await act(async () => femaleBtn.click());

      expect(
        container.querySelector('[data-testid="tier-summary"]')?.textContent,
      ).toBe("Intermediate → Advanced");

      // Enter 1:45:00 -> Advanced -> Elite for Female 30 (beats 1:47:50)
      await act(async () => {
        setInputValue(timeInput, "1:45:00");
      });
      expect(
        container.querySelector('[data-testid="tier-summary"]')?.textContent,
      ).toBe("Advanced → Elite");
      expect(
        container.querySelector('[data-testid="average-pace"]')?.textContent,
      ).toBe("4:59/km");
      expect(
        container.querySelector('[data-testid="vdot-score"]')?.textContent,
      ).toBe("42.6");
      expect(
        container
          .querySelector('[data-testid="cta-predictor"]')
          ?.getAttribute("href"),
      ).toBe("/race-time-predictor?mode=race&race=half&unit=km&h=1&m=45&s=0");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["58", "16:30", "16:22", "Novice → Intermediate"],
    ["68", "18:30", "18:26", "Novice → Intermediate"],
    ["70", "18:56", "18:56", "Intermediate → Advanced"],
    ["75", "20:00", "20:27", "Intermediate → Advanced"],
  ])(
    "shows the exact 3K standard for age %s and marks only a matching reference row",
    async (age, time, standard, tier) => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        await act(async () =>
          root.render(wrap(<RunningStandards distanceId="3k" />)),
        );
        const ageInput = container.querySelector<HTMLInputElement>(
          'input[name="running-standards-age"]',
        )!;
        const timeInput = container.querySelector<HTMLInputElement>(
          'input[name="running-standards-time"]',
        )!;
        await act(async () => {
          setInputValue(ageInput, age);
          setInputValue(timeInput, time);
        });
        expect(
          container.querySelector('[data-testid="tier-summary"]')?.textContent,
        ).toBe(tier);
        const tables = container.querySelector("#standards-tables")!;
        const active = () =>
          tables.querySelectorAll('[data-active-age="true"]');
        expect(
          [...active()].map((row) => row.getAttribute("data-age-row")),
        ).toEqual(age === "70" ? ["70"] : []);
        const note = tables.querySelector('[aria-live="polite"]');
        expect(note?.textContent).toBe(
          `Male, age ${age} · Intermediate standard ${standard}`,
        );
        expect(tables.textContent).not.toContain("Your bracket");
        expect(tables.textContent).not.toContain("70+");
        if (age === "70") {
          const row = active()[0];
          expect(row.closest("table")?.getAttribute("data-gender-table")).toBe(
            "male",
          );
          expect(row.querySelector('th[scope="row"]')?.textContent).toContain(
            "Your age",
          );
          expect(row.querySelectorAll("td")[2].textContent).toBe("18:56");
          const femaleButton = [
            ...container.querySelectorAll<HTMLButtonElement>(
              '[data-slot="tool-choice-group"] button',
            ),
          ].find((button) => button.textContent?.includes("Female"))!;
          await act(async () => femaleButton.click());
          expect(note?.textContent).toBe(
            "Female, age 70 · Intermediate standard 22:06",
          );
          expect(active()).toHaveLength(1);
          const femaleRow = active()[0];
          expect(
            femaleRow.closest("table")?.getAttribute("data-gender-table"),
          ).toBe("female");
          expect(femaleRow.getAttribute("data-age-row")).toBe("70");
          expect(femaleRow.querySelectorAll("td")[2].textContent).toBe("22:06");
        }
        await act(async () => setInputValue(timeInput, "99:99"));
        expect(active()).toHaveLength(0);
        expect(note?.textContent).toBe("");
        await act(async () => {
          setInputValue(timeInput, time);
          setInputValue(ageInput, "");
        });
        expect(active()).toHaveLength(0);
        expect(note?.textContent).toBe("");
      } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
      }
    },
  );

  it("renders default 3K Male / 30 / 14:00 profile with 400m lap split, 12-row tables, and custom km predictor CTA", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="3k" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("0:05 away from Intermediate (13:55)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("4:40/km");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("7:31/mi");
    expect(
      doc.querySelector('[data-testid="lap-400m-split"]')?.textContent,
    ).toBe("1:52 / 400m lap");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("40.1");
    expect(
      doc.querySelector('[data-testid="cta-vdot"]')?.getAttribute("href"),
    ).toBe("/vdot-calculator?d=3000&t=840&unit=km");
    expect(
      doc.querySelector('[data-testid="cta-predictor"]')?.getAttribute("href"),
    ).toBe("/race-time-predictor?mode=race&race=custom&unit=km&d=3&m=14&s=0");

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-3k-time-by-age-chart.png");
    const captions = doc.querySelectorAll("table[data-gender-table] caption");
    expect(captions).toHaveLength(2);
    for (const caption of captions) {
      expect(caption.textContent).toContain("for the ages shown");
    }
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average 3K and 3000m running time chart by age and gender from beginner to elite",
    );
    expect(chartImg?.getAttribute("loading")).toBe("lazy");
  });

  it.each([
    ["68", "31:30", "31:07", "Novice → Intermediate"],
    ["70", "31:58", "31:58", "Intermediate → Advanced"],
    ["80", "35:00", "37:36", "Intermediate → Advanced"],
  ])(
    "shows the exact 3-mile standard for age %s and marks only a matching reference row",
    async (age, time, standard, tier) => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        await act(async () =>
          root.render(wrap(<RunningStandards distanceId="3-mile" />)),
        );
        const ageInput = container.querySelector<HTMLInputElement>(
          'input[name="running-standards-age"]',
        )!;
        const timeInput = container.querySelector<HTMLInputElement>(
          'input[name="running-standards-time"]',
        )!;
        await act(async () => {
          setInputValue(ageInput, age);
          setInputValue(timeInput, time);
        });
        expect(
          container.querySelector('[data-testid="tier-summary"]')?.textContent,
        ).toBe(tier);
        const tables = container.querySelector("#standards-tables")!;
        const active = tables.querySelectorAll('[data-active-age="true"]');
        expect(
          [...active].map((row) => row.getAttribute("data-age-row")),
        ).toEqual(age === "70" ? ["70"] : []);
        const note = tables.querySelector('[aria-live="polite"]');
        expect(note?.textContent).toBe(
          `Male, age ${age} · Intermediate standard ${standard}`,
        );
        expect(tables.querySelectorAll("caption")).toHaveLength(2);
        for (const caption of tables.querySelectorAll("caption")) {
          expect(caption.textContent).toContain("for the ages shown");
        }
        expect(tables.textContent).not.toContain("Your bracket");
        expect(tables.textContent).not.toContain("70+");
        if (age === "70") {
          expect(
            active[0].closest("table")?.getAttribute("data-gender-table"),
          ).toBe("male");
          expect(
            active[0].querySelector('th[scope="row"]')?.textContent,
          ).toContain("Your age");
          expect(active[0].querySelectorAll("td")[2].textContent).toBe("31:58");
          const femaleBtn = [
            ...container.querySelectorAll<HTMLButtonElement>(
              '[data-slot="tool-choice-group"] button',
            ),
          ].find((btn) => btn.textContent?.includes("Female"))!;
          await act(async () => femaleBtn.click());
          expect(note?.textContent).toBe(
            "Female, age 70 · Intermediate standard 37:17",
          );
          expect(
            tables.querySelectorAll('[data-active-age="true"]'),
          ).toHaveLength(1);
          expect(
            tables
              .querySelector(
                'table[data-gender-table="female"] [data-active-age="true"]',
              )
              ?.getAttribute("data-age-row"),
          ).toBe("70");
        }
        await act(async () => setInputValue(ageInput, ""));
        expect(tables.querySelector('[data-active-age="true"]')).toBeNull();
        expect(note?.textContent).toBe("");
      } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
      }
    },
  );

  it("renders default Male / 30 / 24:00 3-mile profile with imperial primary pace, VDOT, 3 Riegel predictions, and 12-row tables", () => {
    const html = renderToStaticMarkup(
      wrap(<RunningStandards distanceId="3-mile" />),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(
      doc.querySelector('[data-testid="tier-summary"]')?.textContent,
    ).toBe("Novice → Intermediate");
    expect(
      doc.querySelector('[data-testid="next-tier-gap"]')?.textContent,
    ).toContain("0:30 away from Intermediate (23:30)");
    expect(
      doc.querySelector('[data-testid="average-pace"]')?.textContent,
    ).toBe("8:00/mi");
    expect(
      doc.querySelector('[data-testid="average-pace-secondary"]')?.textContent,
    ).toBe("4:58/km");
    expect(
      doc.querySelector('[data-testid="vdot-score"]')?.textContent,
    ).toBe("38.5");

    const predictionLabels = [
      ...doc.querySelectorAll('[data-testid="riegel-predictions"] dt'),
    ].map((el) => el.textContent);
    expect(predictionLabels).toEqual(["5K", "10K", "1 Mile"]);

    const predictionsText =
      doc.querySelector('[data-testid="riegel-predictions"]')?.textContent ??
      "";
    expect(predictionsText).toContain("24:54");
    expect(predictionsText).toContain("51:56");
    expect(predictionsText).toContain("7:29");

    const maleRows = doc.querySelectorAll(
      'table[data-gender-table="male"] tbody tr',
    );
    const femaleRows = doc.querySelectorAll(
      'table[data-gender-table="female"] tbody tr',
    );
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);

    const chartImg = doc.querySelector("img");
    expect(
      decodeURIComponent(chartImg?.getAttribute("src") ?? ""),
    ).toContain("/images/charts/average-3-mile-run-time-by-age-chart.png");
    expect(chartImg?.getAttribute("alt")).toBe(
      "Average 3 mile run time chart by age and gender from beginner to elite",
    );
  });
});
