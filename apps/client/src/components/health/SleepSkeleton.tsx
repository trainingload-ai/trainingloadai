import type { HealthRange } from "@/components/metrics/metric-chart-policy";

export function SleepSkeleton({
  range,
  showReadout = true,
}: {
  range: HealthRange;
  showReadout?: boolean;
}) {
  const latest = range === "latest";
  const heights = range === "3" ? [72, 78, 75] : [72, 78, 75, 80, 76, 71, 74];
  return (
    <div aria-hidden="true" className="flex w-full grow flex-col gap-3 motion-safe:animate-pulse">
      {showReadout && (
        <div className="flex min-h-14 items-center justify-between">
          <div className="space-y-2">
            <div className="h-5 w-24 rounded bg-muted" />
            <div className="h-3 w-32 rounded bg-muted" />
          </div>
          <div className="h-3 w-14 rounded bg-muted" />
        </div>
      )}
      <div className="relative grow">
        {latest ? (
          <div className="absolute inset-0 flex gap-2">
            <div className="flex w-12 flex-col items-end justify-around">
              {[0, 1, 2, 3].map(i => <span key={i} className="h-2 w-8 rounded bg-muted" />)}
            </div>
            <div className="flex flex-1 gap-px">
              {[[50, 2], [75, 2], [50, 3], [25, 2], [50, 1]].map(([top, flex], i) => (
                <span
                  key={i}
                  data-skeleton-stage=""
                  className="relative h-[22%] rounded-sm bg-foreground/10"
                  style={{ top: top + "%", flex }}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-end justify-around">
            <div className="absolute inset-x-0 bottom-0 h-3/4 bg-foreground/[0.025]">
              <div className="h-px bg-foreground/15" />
              <div className="relative top-1/3 h-1/4 bg-foreground/[0.04]" />
            </div>
            {heights.map((height, i) => (
              <div key={i} data-skeleton-bar="" className="w-3.5 overflow-hidden rounded-t-sm bg-foreground/10" style={{ height: height + "%" }}>
                <div className="h-1/4 bg-foreground/[0.06]" />
                <div className="h-1/5 bg-foreground/10" />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex justify-around">
        {Array.from({ length: latest ? 4 : heights.length }, (_, i) => (
          <span key={i} className="h-2 w-6 rounded bg-muted" />
        ))}
      </div>
    </div>
  );
}
