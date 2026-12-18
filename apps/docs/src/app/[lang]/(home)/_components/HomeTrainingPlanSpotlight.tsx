import { ArrowRight } from "lucide-react";
import { TrackedLink } from "@/components/TrackedLink";
import styles from "./home-landing.module.css";

export const HOME_RUNNING_PLAN_ROUTES = [
  "/couch-to-5k-training-plan",
  "/5k-training-plan",
  "/10k-training-plan",
  "/half-marathon-training-plan",
  "/marathon-training-plan",
] as const;

export type HomeTrainingPlanSpotlightCopy = {
  eyebrow: string;
  title: string;
  subtitle: string;
  browseAll: string;
  planCta: string;
  freeLabel: string;
  freeTitle: string;
  freeText: string;
  aiLabel: string;
  aiTitle: string;
  aiText: string;
  plans: Array<{
    marker: string;
    title: string;
    meta: string;
  }>;
};

const planTileLayouts = [
  "col-span-2 min-h-[15rem] md:col-span-7 md:min-h-[18.5rem] md:row-span-2",
  "col-span-1 min-h-[10rem] md:col-span-5 md:min-h-[9.25rem]",
  "col-span-1 min-h-[10rem] md:col-span-5 md:min-h-[9.25rem]",
  "col-span-1 min-h-[11rem] md:col-span-5 md:min-h-[10.5rem]",
  "col-span-1 min-h-[11rem] md:col-span-7 md:min-h-[10.5rem]",
] as const;

export function HomeTrainingPlanSpotlight({
  copy,
  prefix,
}: {
  copy: HomeTrainingPlanSpotlightCopy;
  prefix: string;
}) {
  const plans = HOME_RUNNING_PLAN_ROUTES.map((href, index) => ({
    ...copy.plans[index],
    href,
  })).filter((plan) => plan.title);

  return (
    <section
      id="free-running-plans"
      aria-labelledby="free-running-plans-title"
      className={styles.section}
    >
      <div
        className={`${styles.shell} grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start lg:gap-14`}
      >
        <div className="lg:sticky lg:top-24 lg:self-start">
          <h2 id="free-running-plans-title" className={styles.sectionTitle}>
            {copy.title}
          </h2>
          <p className={styles.sectionCopy}>{copy.subtitle}</p>

          <div className="mt-7">
            <TrackedLink
              href={`${prefix}/plan`}
              eventName="home_plan_hub_click"
              eventProperties={{ placement: "free_plan_spotlight" }}
              className={styles.primaryButton}
            >
              <span>{copy.browseAll}</span>
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </TrackedLink>
          </div>

          <dl className="mt-8 divide-y divide-divider border-t border-divider">
            <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:gap-4">
              <dt className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">
                {copy.freeLabel}
              </dt>
              <dd className="text-sm font-medium leading-6 text-foreground">
                {copy.freeTitle}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:gap-4">
              <dt className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">
                {copy.aiLabel}
              </dt>
              <dd className="text-sm font-medium leading-6 text-foreground">
                {copy.aiTitle}
              </dd>
            </div>
          </dl>
        </div>

        <div className="relative lg:pt-1">
          <ol className="grid grid-cols-2 gap-3.5 md:auto-rows-fr md:grid-cols-12">
            {plans.map((plan, index) => (
              <li
                key={plan.href}
                className={planTileLayouts[index] ?? "md:col-span-6"}
              >
                <TrackedLink
                  href={`${prefix}${plan.href}`}
                  eventName="home_plan_distance_click"
                  eventProperties={{
                    placement: "free_plan_spotlight",
                    target: plan.href,
                    position: index + 1,
                  }}
                  data-home-card="true"
                  className={[
                    "group relative flex h-full min-h-full flex-col overflow-hidden border-0 p-5 transition-[background-color,box-shadow,transform] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:p-6",
                    index === 0
                      ? "rounded-overlay bg-[#113325] text-[#F0FDF4] hover:-translate-y-0.5 hover:bg-[#143D2C] dark:bg-[#113325] dark:hover:bg-[#164230]"
                      : "rounded-surface bg-surface text-foreground hover:-translate-y-0.5 hover:bg-card hover:shadow-card dark:bg-surface dark:hover:bg-card",
                  ].join(" ")}
                >
                  <span
                    aria-hidden="true"
                    className={[
                      "pointer-events-none absolute -right-2 -top-4 select-none whitespace-nowrap font-black tabular-nums tracking-[-0.06em] transition-transform duration-300 group-hover:-translate-x-1 motion-reduce:transition-none",
                      index === 0
                        ? "text-[clamp(3.75rem,7.2vw,6.75rem)] text-[#A7F3D0]/[0.14]"
                        : "text-[clamp(4rem,7vw,6.5rem)] text-foreground/[0.04] dark:text-foreground/[0.065]",
                    ].join(" ")}
                  >
                    {plan.marker}
                  </span>

                  <div className="relative z-10 flex items-start justify-between gap-4">
                    <span
                      className={[
                        "inline-flex min-h-7 items-center rounded-compact border-0 px-2.5 text-xs font-semibold tabular-nums tracking-tight",
                        index === 0
                          ? "bg-white/12 text-[#D1FAE5]"
                          : "bg-background/80 text-foreground dark:bg-surface-strong",
                      ].join(" ")}
                    >
                      {plan.marker}
                    </span>
                    <span
                      className={[
                        "grid size-8 place-items-center rounded-control border-0 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none",
                        index === 0
                          ? "bg-white/10 text-[#D1FAE5]"
                          : "bg-background/70 text-muted-foreground group-hover:text-foreground dark:bg-surface-strong/70",
                      ].join(" ")}
                    >
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </span>
                  </div>

                  <div
                    className={[
                      "relative z-10 mt-auto",
                      index === 0 ? "pt-8" : "pt-5 sm:pt-7",
                    ].join(" ")}
                  >
                    <h3
                      className={[
                        "font-bold leading-tight tracking-tight",
                        index === 0
                          ? "max-w-sm text-3xl sm:text-4xl"
                          : "max-w-xs text-lg sm:text-2xl",
                      ].join(" ")}
                    >
                      {plan.title}
                    </h3>
                    <p
                      className={[
                        "mt-2 max-w-sm text-xs font-medium leading-5 sm:text-sm sm:leading-6",
                        index === 0
                          ? "text-[#C4F1DA]/85"
                          : "text-muted-foreground",
                      ].join(" ")}
                    >
                      {plan.meta}
                    </p>
                  </div>

                  <span
                    className={[
                      "relative z-10 mt-4 text-xs font-semibold tracking-[0.04em]",
                      index === 0 ? "block" : "hidden sm:block",
                      index === 0
                        ? "text-[#A7F3D0]/85"
                        : "text-muted-foreground",
                    ].join(" ")}
                  >
                    {copy.planCta}
                  </span>
                </TrackedLink>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
