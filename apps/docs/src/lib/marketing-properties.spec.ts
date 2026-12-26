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
