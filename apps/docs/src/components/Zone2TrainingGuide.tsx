import Image from "next/image";
import { zone2Guide as copy } from "@/lib/zone-2-guide";
import { BlogArticleLink } from "@/components/BlogArticleLink";
import { ClientMessages } from "@/components/ClientMessages";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { Zone2QuickCheck } from "@/components/calculators/Zone2QuickCheck";

function GuideTable({
  table,
}: {
  table: { caption: string; headings: string[]; rows: string[][] };
}) {
  return (
    <ScrollableRegion
      label={table.caption}
      className="not-prose @container my-6 overflow-x-auto"
    >
      <table className="w-full table-fixed border-separate border-spacing-0 text-left text-sm leading-6 text-foreground @max-2xl:block @max-2xl:min-w-0! @2xl:text-base">
        <caption className="sr-only">{table.caption}</caption>
        <thead className="@max-2xl:sr-only">
          <tr className="text-muted-foreground">
            {table.headings.map((heading, index) => (
              <th
                key={heading}
                scope="col"
                className={`px-3 py-2 font-medium ${index === 0 ? "sticky left-0 w-1/5 bg-background" : index === 1 ? "w-[30%]" : ""}`}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="@max-2xl:block">
          {table.rows.map(([label, ...cells]) => (
            <tr
              key={label}
              className="align-top bg-background odd:bg-muted @max-2xl:block @max-2xl:p-4"
            >
              <th
                scope="row"
                className="sticky left-0 bg-inherit px-3 py-3 font-semibold @max-2xl:block @max-2xl:p-0 @max-2xl:text-base"
              >
                {label}
              </th>
              {cells.map((cell, index) => (
                <td
                  key={cell}
                  className="px-3 py-3 @max-2xl:mt-2 @max-2xl:block @max-2xl:p-0"
                >
                  <span
                    aria-hidden="true"
                    className="block font-medium text-muted-foreground @2xl:hidden"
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

function GuideLinks({ links }: { links: { href: string; label: string }[] }) {
  return (
    <ul className="not-prose my-5 grid gap-x-6 gap-y-3 text-base sm:grid-cols-2">
      {links.map(({ href, label }) => (
        <li key={href}>
          <BlogArticleLink
            contentLanguage="en"
            sourceBlogSlug="zone-2-training-guide"
            href={href}
            className="font-medium underline underline-offset-4"
          >
            {label}
          </BlogArticleLink>
        </li>
      ))}
    </ul>
  );
}

export function Zone2TrainingGuide() {
  const { definition, methods, chart, execution, weekly, progress, mistakes } =
    copy;
  return (
    <>
      <p className="font-medium">{copy.intro}</p>
      <ClientMessages locale="en" namespaces={["zone2TrainingGuide.quick"]}>
        <Zone2QuickCheck />
      </ClientMessages>

      <h2>{definition.title}</h2>
      <p>{definition.body}</p>
      <p>{definition.physiology}</p>
      <p>{definition.takeaway}</p>

      <h2>{methods.title}</h2>
      <p>{methods.body}</p>
      <GuideTable table={methods} />
      <p>{methods.example}</p>
      <GuideLinks links={methods.tools} />
      <figure>
        <Image
          src="/images/charts/zone-2-training-zones-and-lactate-chart.png"
          width={1200}
          height={900}
          sizes="(max-width: 768px) 100vw, 720px"
          alt={chart.alt}
          className="mx-auto h-auto w-full max-w-[45rem]"
        />
        <figcaption>{chart.caption}</figcaption>
      </figure>

      <h2>{execution.title}</h2>
      <h3>{execution.running}</h3>
      <p>{execution.runBody}</p>
      <p>{execution.drift}</p>
      <h3>{execution.cycling}</h3>
      <p>{execution.bikeBody}</p>
      <p>{execution.steady}</p>

      <h2>{weekly.title}</h2>
      <p>{weekly.intro}</p>
      <p>{weekly.rule}</p>
      <GuideTable table={weekly} />
      <p>{weekly.note}</p>
      <GuideLinks links={weekly.links} />

      <h2>{progress.title}</h2>
      <p>{progress.intro}</p>
      <p className="rounded-control bg-muted p-4 text-foreground">
        {progress.example}
      </p>
      <p>{progress.interpretation}</p>
      <p>{progress.next}</p>
      <GuideLinks links={progress.links} />

      <h2>{mistakes.title}</h2>
      <ol>
        {mistakes.items.map(([title, detail]) => (
          <li key={title}>
            <strong>{title}</strong> {detail}
          </li>
        ))}
      </ol>

      <h2>{copy.faqTitle}</h2>
      {copy.faq.map(({ question, answer }) => (
        <section key={question}>
          <h3>{question}</h3>
          <p>{answer}</p>
        </section>
      ))}

      <h2>{copy.sourcesTitle}</h2>
      <GuideLinks links={copy.sources} />
    </>
  );
}
