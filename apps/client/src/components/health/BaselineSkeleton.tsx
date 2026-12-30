import { cn } from "@/lib/utils";

const dotHeights = {
  "3": [40, 53, 46],
  "7": [42, 50, 39, 52, 47, 57, 45],
};

export function BaselineSkeleton({
  range,
  expanded,
}: {
  range: "latest" | "3" | "7";
  expanded?: boolean;
}) {
  if (range === "latest") {
    return (
      <div aria-hidden="true" className="grid justify-items-center gap-3 motion-safe:animate-pulse">
        <div className="h-8 w-20 rounded-control bg-muted" />
        <div className="h-3 w-28 rounded bg-muted" />
        <div className="h-3 w-16 rounded bg-muted" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="w-full space-y-3 motion-safe:animate-pulse">
      <div className="flex min-h-14 items-center justify-between">
        <div className="space-y-2">
          <div className="h-6 w-16 rounded bg-muted" />
          <div className="h-3 w-28 rounded bg-muted" />
        </div>
        <div className="space-y-2">
          <div className="ml-auto h-3 w-10 rounded bg-muted" />
          <div className="h-3 w-20 rounded bg-muted" />
        </div>
      </div>
      <div className={cn("flex flex-col gap-2 px-3 py-2", expanded ? "h-[260px]" : "h-[164px]")}>
        <div className="relative flex flex-1 justify-between">
          <div className="absolute inset-0 flex flex-col justify-between">
            {[0, 1, 2, 3].map((line) => <div key={line} className="h-px bg-muted" />)}
          </div>
          <div className="absolute inset-x-0 top-1/3 h-1/3 bg-muted/40" />
          {dotHeights[range].map((top, index) => (
            <div key={index} data-skeleton-dot="" className="relative size-2 rounded-full bg-muted-foreground/25" style={{ top: top + "%" }} />
          ))}
        </div>
        <div className="flex justify-between">
          {Array.from({ length: range === "3" ? 3 : 4 }, (_, i) => (
            <div key={i} className="h-2 w-7 rounded bg-muted" />
          ))}
        </div>
      </div>
    </div>
  );
}
