import { it, expect } from "vitest";
import { safeBrowserProperties } from "@shared/product-analytics";
import { marketingProperties } from "./marketing-properties";

it.each(["trust", "terms-and-conditions"])(
  "recognizes %s without retaining a query",
  (section) => {
    const page_path = "/en/" + section;
    expect(marketingProperties({ page_path: page_path + "?CANARY" })).toEqual({
      page_path,
    });
  },
);
it.each(
  "running_calorie_chart_png share_result_card print_result_card copy_zones_table copy_predictions_summary copy_splits_table download_pace_band_png print_pace_band select_file markdown".split(
    " ",
  ),
)("keeps tool action %s", (action) => {
  expect(marketingProperties({ action, status: "parsed" })).toEqual({
    action,
    status: "parsed",
  });
  expect(marketingProperties({ status: "repaired" })).toEqual({
    status: "repaired",
  });
  expect(marketingProperties({ action: "CANARY", status: "CANARY" })).toEqual(
    {},
  );
});
it("retains only known route chunks and build coordinates", () => {
  const valid =
    "/_next/static/chunks/app/%5Blang%5D/(home)/trust/page-ce249b2276350bf5.js";
  const paths = [
    valid,
    valid.replace("%5Blang%5D", "[lang]"),
    valid.replace("trust", ".."),
    valid.replace("trust", "%2e%2e"),
    valid.replace("trust", "secret"),
    valid + "?token=x",
    valid + "#x",
    valid.replace("trust", "trust%2Fsecret"),
  ];
  const frames = paths.map((filename) => ({
    filename: "https://www.trainingload.ai" + filename,
    lineno: 1,
    context_line: "CANARY",
  }));
  frames.push({ ...frames[0], filename: "https://evil.invalid" + valid });
  expect(
    safeBrowserProperties(
      { $exception_list: [{ type: "TypeError", stacktrace: { frames } }] },
      "docs",
    ).$exception_list,
  ).toEqual([
    {
      type: "TypeError",
      value: "TypeError",
      stacktrace: {
        type: "raw",
        frames: paths.slice(0, 2).map((filename) => ({ filename, lineno: 1 })),
      },
    },
  ]);
});

it("preserves Client route chunks, chunk_id, frame metadata, mechanism, and redacted exception value", () => {
  const clientChunk =
    "/_next/static/chunks/app/%5Blocale%5D/%28main%29/calendar/page-0123456789abcdef.js";
  const mcpChunk =
    "/_next/static/chunks/app/[locale]/(main)/settings/mcp/page-abcdef0123456789.js";
  const chunkId = "01941234-5678-7abc-8def-0123456789ab";
  const result = safeBrowserProperties(
    {
      $exception_level: "error",
      $exception_list: [
        {
          type: "TypeError",
          value: "Cannot read properties for athlete@example.com with sk-1234567890abcdef",
          mechanism: { type: "onerror", handled: false, secret: "CANARY" },
          stacktrace: {
            frames: [
              {
                filename: "https://app.trainingload.ai" + clientChunk,
                chunk_id: chunkId,
                platform: "web:javascript",
                in_app: true,
                lineno: 42,
                colno: 7,
                function: "renderCalendar https://app.trainingload.ai/x?token=CANARY",
                context_line: "CANARY",
              },
              {
                filename: "https://app.trainingload.ai" + mcpChunk,
                chunk_id: "bad chunk id!",
                platform: "web:javascript",
                in_app: true,
                lineno: 10,
                colno: 3,
              },
              {
                filename: "https://app.trainingload.ai/_next/static/chunks/app/%5Blocale%5D/%28main%29/secret/page-0123456789abcdef.js",
                lineno: 1,
              },
            ],
          },
        },
      ],
    },
    "client",
  );
  expect(result.$exception_level).toBe("error");
  expect(result.$exception_list).toEqual([
    {
      type: "TypeError",
      value: "Cannot read properties for [REDACTED_EMAIL] with sk-[REDACTED]",
      mechanism: { type: "onerror", handled: false },
      stacktrace: {
        type: "raw",
        frames: [
          {
            filename: clientChunk,
            chunk_id: chunkId,
            platform: "web:javascript",
            in_app: true,
            lineno: 42,
            colno: 7,
            function: "renderCalendar https://app.trainingload.ai/x",
          },
          {
            filename: mcpChunk,
            platform: "web:javascript",
            in_app: true,
            lineno: 10,
            colno: 3,
          },
        ],
      },
    },
  ]);
  expect(JSON.stringify(result)).not.toContain("CANARY");
});
