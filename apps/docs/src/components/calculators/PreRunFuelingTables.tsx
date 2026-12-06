import {
  PRE_RUN_FOOD_CHEAT_SHEET,
  PRE_RUN_TIMING_ROWS,
} from "@/lib/pre-run-fueling";

export function PreRunFuelingTables({
  kind,
}: {
  kind: "timing" | "foods";
}) {
  if (kind === "timing") {
    return (
      <div
        className="not-prose my-6 max-w-full overflow-x-auto rounded-surface border border-border focus-visible:outline-2 focus-visible:outline-ring"
        role="region"
        tabIndex={0}
        aria-label="Pre-run fueling timing chart"
      >
        <table className="w-full text-sm">
          <caption className="sr-only">
            What and when to eat before a run by timing window
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
              >
                Timing Window
              </th>
              <th
                scope="col"
                className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
              >
                Carb Target
              </th>
              <th
                scope="col"
                className="bg-secondary p-3 text-left font-semibold"
              >
                Recommended Foods
              </th>
              <th
                scope="col"
                className="bg-secondary p-3 text-left font-semibold"
              >
                Foods to Avoid
              </th>
            </tr>
          </thead>
          <tbody>
            {PRE_RUN_TIMING_ROWS.map((row) => (
              <tr key={row.window}>
                <th
                  scope="row"
                  className="whitespace-nowrap border-t border-border p-3 text-left font-medium align-top"
                >
                  {row.window}
                </th>
                <td className="whitespace-pre-line border-t border-border p-3 align-top tabular-nums">
                  {row.carbTarget}
                </td>
                <td className="border-t border-border p-3 align-top">
                  {row.bestFoods}
                </td>
                <td className="border-t border-border p-3 align-top text-muted-foreground">
                  {row.avoid}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div
      className="not-prose my-6 max-w-full overflow-x-auto rounded-surface border border-border focus-visible:outline-2 focus-visible:outline-ring"
      role="region"
      tabIndex={0}
      aria-label="Pre-run food carb cheat sheet"
    >
      <table className="w-full text-sm tabular-nums">
        <caption className="sr-only">
          12 classic pre-run foods with carbohydrates per serving and best
          timing window
        </caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
            >
              Food (Standard Serving)
            </th>
            <th
              scope="col"
              className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
            >
              Carbs / Serving
            </th>
            <th
              scope="col"
              className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
            >
              Best Timing Window
            </th>
          </tr>
        </thead>
        <tbody>
          {PRE_RUN_FOOD_CHEAT_SHEET.map((item) => (
            <tr key={item.food}>
              <th
                scope="row"
                className="whitespace-nowrap border-t border-border p-3 text-left font-medium"
              >
                {item.food}
              </th>
              <td className="whitespace-nowrap border-t border-border p-3">
                {item.carbs}
              </td>
              <td className="whitespace-nowrap border-t border-border p-3">
                {item.bestWindow}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
