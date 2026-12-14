import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../../../../../packages/messages/client-core/zh.json";
import { ActivityStatsPreviewCard } from "./ActivityStatsPreviewCard";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const SAMPLE_DAYS = [
  { date: "2026-12-10", count: 1 },
  { date: "2026-12-12", count: 3 },
];

describe("ActivityStatsPreviewCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("places the heatmap legend on the left and the trailing arrow icon on the right while preserving the accessible open label (zh)", () => {
    const onHover = vi.fn();
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivityStatsPreviewCard days={SAMPLE_DAYS} onHover={onHover} />
      </NextIntlClientProvider>,
    );

    const link = screen.getByRole("link", {
      name: zhMessages.V2ActivitiesPage.statsCard.open,
    });
    expect(link).toHaveAttribute("href", "/activities/stats");

    const header = link.firstElementChild as HTMLElement;
    expect(header.children).toHaveLength(2);

    const [legendSlot, trailingSlot] = Array.from(header.children) as HTMLElement[];
    expect(legendSlot).toHaveAttribute("aria-hidden", "true");
    expect(legendSlot).toHaveTextContent(
      `${zhMessages.V2ActivitiesStatsPage.heatmap.less}${zhMessages.V2ActivitiesStatsPage.heatmap.more}`,
    );

    const srLabel = trailingSlot.querySelector(".sr-only");
    expect(srLabel).toHaveTextContent(zhMessages.V2ActivitiesPage.statsCard.open);

    const arrowSvg = trailingSlot.querySelector("svg");
    expect(arrowSvg).not.toBeNull();
    expect(arrowSvg).toHaveAttribute("aria-hidden", "true");
    expect(arrowSvg).toHaveClass(
      "h-3.5",
      "w-3.5",
      "text-muted-foreground",
      "transition-transform",
      "group-hover:translate-x-0.5",
    );

    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    expect(onHover).toHaveBeenCalledTimes(2);
  });

  it("renders localized legend and accessible label in English", () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ActivityStatsPreviewCard days={SAMPLE_DAYS} />
      </NextIntlClientProvider>,
    );

    const link = screen.getByRole("link", {
      name: enMessages.V2ActivitiesPage.statsCard.open,
    });
    const header = link.firstElementChild as HTMLElement;
    const [legendSlot, trailingSlot] = Array.from(header.children) as HTMLElement[];

    expect(legendSlot).toHaveTextContent(
      `${enMessages.V2ActivitiesStatsPage.heatmap.less}${enMessages.V2ActivitiesStatsPage.heatmap.more}`,
    );
    expect(trailingSlot.querySelector(".sr-only")).toHaveTextContent(
      enMessages.V2ActivitiesPage.statsCard.open,
    );
    expect(trailingSlot.querySelector("svg")).not.toBeNull();
  });
});
