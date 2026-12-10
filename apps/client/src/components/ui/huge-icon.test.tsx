import React from "react";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_HUGE_ICON_STROKE_WIDTH, HugeIcon } from "./huge-icon";

describe("HugeIcon", () => {
  it("renders a tree-shaken Hugeicons SVG with the default 1.75 stroke width", () => {
    const { container } = render(
      <HugeIcon
        icon={BubbleChatIcon}
        className="size-4 shrink-0"
        aria-hidden="true"
      />,
    );

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveClass("size-4", "shrink-0");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute(
      "stroke-width",
      String(DEFAULT_HUGE_ICON_STROKE_WIDTH),
    );
    expect(svg?.querySelector("path")).toHaveAttribute(
      "stroke-width",
      String(DEFAULT_HUGE_ICON_STROKE_WIDTH),
    );
  });

  it("allows overriding strokeWidth and size", () => {
    const { container } = render(
      <HugeIcon icon={BubbleChatIcon} size={18} strokeWidth={2.1} />,
    );

    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("width", "18");
    expect(svg).toHaveAttribute("height", "18");
    expect(svg).toHaveAttribute("stroke-width", "2.1");
  });
});
