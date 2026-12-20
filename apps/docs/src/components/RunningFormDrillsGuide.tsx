import { runningFormDrillsGuide as copy } from "@/lib/running-form-drills";
import { BlogArticleLink } from "@/components/BlogArticleLink";
import { ScrollableRegion } from "@/components/ScrollableRegion";

function DrillsTable({
  table,
}: {
  table: { caption: string; headings: string[]; rows: string[][] };
}) {
  return (
    <ScrollableRegion
      label={table.caption}
      className="not-prose @container my-7 overflow-x-auto rounded-surface bg-card shadow-card @max-2xl:overflow-visible @max-2xl:rounded-none @max-2xl:bg-transparent @max-2xl:shadow-none"
    >
      <table className="w-full border-separate border-spacing-0 text-left text-sm leading-6 text-foreground @max-2xl:block @max-2xl:min-w-0!">
        <caption className="sr-only">{table.caption}</caption>
        <thead className="@max-2xl:sr-only">
          <tr className="bg-secondary text-muted-foreground">
            {table.headings.map((heading, index) => (
              <th
                key={heading}
                scope="col"
                className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${
                  index === 0
                    ? "sticky left-0 z-10 min-w-[11rem] bg-secondary shadow-[inset_-1px_0_0_var(--divider)]"
                    : ""
                }`}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="@max-2xl:block">
          {table.rows.map(([drill, ...cells]) => (
            <tr
              key={drill}
              className="align-top bg-card odd:bg-surface @max-2xl:mb-3 @max-2xl:block @max-2xl:rounded-surface @max-2xl:bg-surface @max-2xl:odd:bg-surface @max-2xl:p-4 @max-2xl:last:mb-0"
            >
              <th
                scope="row"
                className="sticky left-0 z-10 border-t border-[var(--divider)] bg-inherit px-4 py-3.5 font-semibold text-foreground shadow-[inset_-1px_0_0_var(--divider)] @max-2xl:static @max-2xl:block @max-2xl:border-t-0 @max-2xl:bg-transparent @max-2xl:p-0 @max-2xl:text-base @max-2xl:shadow-none"
              >
                {drill}
              </th>
              {cells.map((cell, index) => (
                <td
                  key={`${drill}-${index}`}
                  className={`border-t border-[var(--divider)] px-4 py-3.5 @max-2xl:mt-2.5 @max-2xl:block @max-2xl:border-t-0 @max-2xl:p-0 ${
                    index === 1 ? "tabular-nums whitespace-nowrap" : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="block text-xs font-semibold text-muted-foreground @2xl:hidden"
                  >
                    {table.headings[index + 1]}
                  </span>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollableRegion>
  );
}

function MetricLinks({ links }: { links: { href: string; label: string }[] }) {
  return (
    <ul className="not-prose my-6 grid gap-3 text-sm sm:grid-cols-2">
      {links.map(({ href, label }) => (
        <li key={href} className="last:odd:sm:col-span-2">
          <BlogArticleLink
            contentLanguage="en"
            sourceBlogSlug="running-form-drills"
            href={href}
            className="flex items-center justify-between gap-3 rounded-control bg-surface px-4 py-3.5 font-semibold text-foreground no-underline transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{label}</span>
            <span aria-hidden="true">→</span>
          </BlogArticleLink>
        </li>
      ))}
    </ul>
  );
}

export function RunningFormDrillsGuide() {
  const { drillsSection, warmupSection, scheduleSection, metricsSection } =
    copy;

  return (
    <>
      <p className="font-medium text-foreground">{copy.intro}</p>

      <h2>{drillsSection.title}</h2>
      <p>{drillsSection.lead}</p>
      <DrillsTable table={drillsSection.table} />
      <p>{drillsSection.coachingNote}</p>

      <h2>{warmupSection.title}</h2>
      <p>{warmupSection.lead}</p>
      <ol>
        {warmupSection.steps.map((step) => (
          <li key={step.window}>
            <strong className="tabular-nums">{step.window}</strong> —{" "}
            {step.action}
          </li>
        ))}
      </ol>
      <p>{warmupSection.tip}</p>

      <h2>{scheduleSection.title}</h2>
      <p>{scheduleSection.lead}</p>
      <ul>
        {scheduleSection.rules.map((rule) => (
          <li key={rule.label}>
            <strong>{rule.label}:</strong> {rule.detail}
          </li>
        ))}
      </ul>

      <h2>{metricsSection.title}</h2>
      <p>{metricsSection.lead}</p>
      <ul>
        {metricsSection.points.map((point) => (
          <li key={point.label}>
            <strong>{point.label}:</strong> {point.detail}
          </li>
        ))}
      </ul>
      <MetricLinks links={metricsSection.links} />

      <h2>{copy.faqTitle}</h2>
      <div className="not-prose mt-5 grid gap-3.5">
        {copy.faq.map(({ question, answer }) => (
          <section
            key={question}
            className="rounded-surface bg-surface px-5 py-4"
          >
            <h3 className="text-base font-semibold leading-snug text-foreground">
              {question}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {answer}
            </p>
          </section>
        ))}
      </div>
    </>
  );
}
