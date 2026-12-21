import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  BandageIcon,
  Moon02Icon,
  MountainIcon,
  ShipWheelIcon,
  ThermometerIcon,
  TreePalmIcon,
} from "@hugeicons/core-free-icons";
import { MedalIcon } from "@phosphor-icons/react/dist/ssr/Medal";
import { PersonSimpleBikeIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleBike";
import { PersonSimpleRunIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleRun";
import { PersonSimpleSwimIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleSwim";
import { DayMarkerBadge, DayMarkerBadges } from "./DayMarkerBadge";
import { HikingIcon, RowingIcon, sportIcons } from "./client-icons";

describe("calendar day markers", () => {
  it.each([
    ["REST", "success", Moon02Icon],
    ["SICK", "destructive", ThermometerIcon],
    ["INJURED", "warning", BandageIcon],
    ["VACATION", "info", TreePalmIcon],
  ] as const)(
    "uses the calendar surface and icon for %s",
    (type, token, icon) => {
      const html = renderToStaticMarkup(
        <DayMarkerBadge type={type}>{type}</DayMarkerBadge>,
      );
      expect(html).toContain(`bg-${token}-soft text-${token}`);
      expect(html).toContain(
        renderToStaticMarkup(
          <HugeiconsIcon
            className="size-3 shrink-0"
            icon={icon}
            strokeWidth={1.75}
            aria-hidden="true"
          />,
        ),
      );
      expect(html).toContain(`>${type}</span>`);
    },
  );

  it.each(["en", "zh", "zh-hant", "ja", "de", "fr", "es", "pt-BR", "ko", "it"])(
    "renders four labels for Coach and an extra note for Features in %s",
    (locale) => {
      const messages = JSON.parse(
        readFileSync(
          new URL(
            `../../../../../packages/messages/docs/${locale}.json`,
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const { lifeTags, items } = messages.aiCoachPages.collection.scenarios;
      const { statusTags } = messages.features.page.planningPush;
      expect(lifeTags).toHaveLength(4);
      expect(
        items.find((item: { id: string }) => item.id === "triathlon")
          .statusTags,
      ).toEqual(lifeTags);
      expect(statusTags).toHaveLength(5);
      for (const labels of [lifeTags, statusTags]) {
        const html = renderToStaticMarkup(<DayMarkerBadges labels={labels} />);
        expect(
          [...html.matchAll(/data-day-marker="([^"]+)"/g)].map((m) => m[1]),
        ).toEqual(
          ["REST", "SICK", "INJURED", "VACATION", "NOTE"].slice(
            0,
            labels.length,
          ),
        );
        expect(html.replace(/<[^>]+>/g, "")).toBe(labels.join(""));
      }
    },
  );
});

describe("sport icons", () => {
  it.each([
    ["running", PersonSimpleRunIcon, "fill"],
    ["cycling", PersonSimpleBikeIcon, "fill"],
    ["swimming", PersonSimpleSwimIcon, "fill"],
    ["triathlon", MedalIcon, "regular"],
  ] as const)(
    "uses the client glyph and weight for %s",
    (sport, Expected, weight) => {
      const Icon = sportIcons[sport];
      expect(renderToStaticMarkup(<Icon className="size-4" />)).toBe(
        renderToStaticMarkup(
          <Expected className="size-4" weight={weight} aria-hidden="true" />,
        ),
      );
    },
  );

  it.each([
    [RowingIcon, ShipWheelIcon],
    [HikingIcon, MountainIcon],
  ] as const)("uses the activity detail glyph", (Icon, icon) => {
    expect(renderToStaticMarkup(<Icon />)).toBe(
      renderToStaticMarkup(
        <HugeiconsIcon icon={icon} strokeWidth={1.75} aria-hidden="true" />,
      ),
    );
  });
});
