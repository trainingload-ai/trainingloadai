import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import en from "@trainingloadai/messages/docs/en.json";
import { ECG_RMSSD } from "@/lib/hrv-norms";
import { HrvBaseline } from "./calculators/HrvBaseline";
import { BlogArticleLink } from "./BlogArticleLink";
import { ScrollableRegion } from "./ScrollableRegion";
import { ZoomableImage } from "./ZoomableImage";

const copy = en.hrvNumbersByAge;
const chart = "/images/charts/hrv-numbers-by-age-rmssd-chart.png";
const study =
  "https://pmc.ncbi.nlm.nih.gov/articles/PMC7734556/#table1-2047487319872567";
const sources = {
  garmin: {
    href: "https://support.garmin.com/en-US/?faq=PB1duL5p6V64IQwhNvcRK9",
    moreHref:
      "https://www.garmin.com/en-NZ/garmin-technology/health-science/hrv-status/",
  },
  apple: {
    href: "https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/heartratevariabilitysdnn",
  },
  whoop: {
    href: "https://support.whoop.com/s/article/Heart-Rate-Variability-HRV-Insights-WHOOP-Metrics?language=en_US",
  },
  oura: {
    href: "https://support.ouraring.com/hc/en-us/articles/360025441974-Heart-Rate-Variability",
    moreHref:
      "https://ouraring.com/blog/west-virginia-university-validates-oura/",
  },
};
const t = createTranslator({ locale: "en", messages: copy });
const heading = "text-2xl font-bold tracking-tight sm:text-3xl";
const table =
  "w-full text-sm sm:text-base [&_th]:px-2 [&_th]:py-3 [&_td]:px-2 [&_td]:py-3 [&_tbody_tr:nth-child(odd)]:bg-muted";
const link = (href: string) =>
  function trainingLink(children: ReactNode) {
    return (
      <BlogArticleLink
        href={href}
        sourceBlogSlug="hrv-numbers-by-age"
        contentLanguage="en"
      >
        {children}
      </BlogArticleLink>
    );
  };

function AgeChart() {
  const { age } = copy;
  return (
    <section id="age-chart" className="scroll-mt-32 space-y-4">
      <h2 className={heading}>{age.title}</h2>
      <p>{age.definition}</p>
      <figure>
        <ZoomableImage
          src={chart}
          alt={age.alt}
          width={1200}
          height={900}
          className="h-auto w-full"
        />
        <figcaption className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm">
          <a href={study}>{age.source}</a>
          <a href={chart}>{age.full}</a>
        </figcaption>
      </figure>
      <p>{age.study}</p>
      <p>{age.explanation}</p>
      <ScrollableRegion label={age.caption} className="overflow-x-auto">
        <table className={table + " text-center tabular-nums"}>
          <caption className="pb-3 text-left font-medium">
            {age.caption}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {age.age}
              </th>
              <th scope="col">{age.women}</th>
              <th scope="col">{age.men}</th>
            </tr>
          </thead>
          <tbody>
            {ECG_RMSSD.map(({ min, women, men }) => (
              <tr key={min}>
                <th scope="row" className="whitespace-nowrap text-left">
                  {min === 75
                    ? t("age.oldest", { min })
                    : t("age.band", { min, max: min + 4 })}
                </th>
                {[women, men].map(({ median, p2, p98 }, i) => (
                  <td key={i}>
                    <strong className="block text-base">
                      {median.toFixed(1)}
                    </strong>{" "}
                    <span className="whitespace-nowrap text-muted-foreground">
                      {t("age.range", { low: p2, high: p98 })}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollableRegion>
      <p className="text-sm leading-6 text-muted-foreground">{age.caution}</p>
    </section>
  );
}

export function HrvNumbersByAge() {
  const { devices, baseline, training } = copy;
  return (
    <div className="space-y-10 text-base leading-7 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4">
      <div>
        <p className="text-lg leading-7">
          {copy.intro} <a href="#age-chart">{copy.jump}</a>
        </p>
        <HrvBaseline />
      </div>
      <AgeChart />
      <section className="space-y-4">
        <h2 className={heading}>{baseline.title}</h2>
        <p>{baseline.text}</p>
        <p>{baseline.how}</p>
        <p>{baseline.trend}</p>
      </section>
      <section className="space-y-4">
        <h2 className={heading}>{devices.title}</h2>
        <p>{devices.text}</p>
        <ScrollableRegion label={devices.caption} className="overflow-x-auto">
          <table className={table + " text-left"}>
            <caption className="sr-only">{devices.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{devices.device}</th>
                <th scope="col">{devices.measurement}</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(sources) as (keyof typeof sources)[]).map((key) => {
                const row = devices.rows[key];
                const source = sources[key];
                return (
                  <tr className="align-top" key={key}>
                    <th scope="row">
                      <a href={source.href}>{row.name}</a>
                    </th>
                    <td>
                      {row.detail}{" "}
                      {"more" in row && "moreHref" in source && (
                        <a href={source.moreHref}>{row.more}</a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollableRegion>
      </section>
      <section className="space-y-4">
        <h2 className={heading}>{training.title}</h2>
        <p>
          {t.rich("training.health", {
            records: link("/docs/guide/health-records"),
          })}
        </p>
        <p>
          {t.rich("training.load", {
            load: link("/blog/what-is-training-load"),
            metrics: link("/blog/what-are-ctl-atl-tsb"),
            balance: link("/docs/metrics/pmc/training-stress-balance"),
            form: link("/features/fitness-fatigue-form"),
          })}
        </p>
        <p>
          {t.rich("training.effort", {
            rpe: link("/rpe-scale"),
            zones: link("/heart-rate-zones-calculator"),
          })}
        </p>
        <ul className="space-y-1 text-sm">
          <li>
            <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC11204851/">
              {training.review}
            </a>
          </li>
          <li>
            <a href="https://pubmed.ncbi.nlm.nih.gov/12890036/">
              {training.aging}
            </a>
          </li>
        </ul>
      </section>
      <section className="space-y-6">
        <h2 className={heading}>{copy.faqTitle}</h2>
        {copy.faq.map(({ question, answer }) => (
          <div key={question}>
            <h3 className="mb-2 text-lg font-semibold">{question}</h3>
            <p>{answer}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
