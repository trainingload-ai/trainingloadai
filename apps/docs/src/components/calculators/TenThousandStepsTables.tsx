import type { ReactNode } from "react";
import { tenThousandStepsTables } from "@/lib/ten-thousand-steps";

function ReferenceTable({
  caption,
  headings,
  rows,
}: {
  caption: string;
  headings: string[];
  rows: ReactNode[][];
}) {
  return (
    <div
      className="my-6 max-w-full overflow-x-auto rounded-surface border border-border focus-visible:outline-2 focus-visible:outline-ring"
      role="region"
      tabIndex={0}
      aria-label={caption}
    >
      <table className="w-full text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th
                key={heading}
                scope="col"
                className="whitespace-nowrap bg-secondary p-3 text-left font-semibold"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index}>
              {cells.map((cell, column) =>
                column === 0 ? (
                  <th
                    key={column}
                    scope="row"
                    className="whitespace-nowrap border-t border-border p-3 text-left font-medium"
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    key={column}
                    className="whitespace-nowrap border-t border-border p-3"
                  >
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TenThousandStepsTables({
  kind,
}: {
  kind: "height" | "time" | "calories";
}) {
  const data = tenThousandStepsTables();
  if (kind === "height")
    return (
      <ReferenceTable
        caption="10,000 steps walking and jogging by height"
        headings={[
          "Height",
          "Walk step length",
          "Walking · miles / km",
          "Jogging · miles / km",
        ]}
        rows={data.heights.map(({ label, walk, jog }) => [
          label,
          `${walk.stepLengthCm.toFixed(1)} cm`,
          `${walk.miles.toFixed(2)} mi / ${walk.kilometers.toFixed(2)} km`,
          `${jog.miles.toFixed(2)} mi / ${jog.kilometers.toFixed(2)} km`,
        ])}
      />
    );
  if (kind === "time")
    return (
      <ReferenceTable
        caption="10,000 steps distance and duration at different activity paces"
        headings={[
          "Activity · mph / km/h",
          "Distance · miles / km",
          "Estimated time",
          "Steps per hour",
        ]}
        rows={data.activities.map(
          ({ preset, result, duration, stepsPerHour }) => [
            `${preset.id === "casual_walk" ? "Walking pad" : preset.shortLabel} · ${preset.speedMph.toFixed(1)} / ${result.speedKph.toFixed(2)}`,
            `${result.miles.toFixed(2)} mi / ${result.kilometers.toFixed(2)} km`,
            duration,
            stepsPerHour.toLocaleString("en-US"),
          ],
        )}
      />
    );
  return (
    <ReferenceTable
      caption="Estimated total and net calories for 10,000 steps at 170 cm height"
      headings={[
        "Body weight",
        "Walking pad · kcal",
        "Brisk walk · kcal",
        "Easy jog · kcal",
      ]}
      rows={data.calories.map(({ pounds, kg, results }) => [
        `${pounds} lb (${kg.toFixed(1)} kg)`,
        ...results.map(
          (result) =>
            `${result.caloriesGross} total / ${result.caloriesNet} net`,
        ),
      ])}
    />
  );
}
