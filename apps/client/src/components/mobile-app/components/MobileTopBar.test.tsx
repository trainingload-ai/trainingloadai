import { fireEvent, render, screen } from "@testing-library/react";
import { Menu01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { describe, expect, it, vi } from "vitest";

import {
  MobileTopBar,
  MobileTopBarAction,
  MobileTopBarContent,
} from "./MobileTopBar";

describe("MobileTopBar", () => {
  it("owns the glass frame and its safe-area geometry", () => {
    render(
      <>
        <MobileTopBar
          title="My"
          leading={
            <MobileTopBarAction aria-label="Open menu" edge="leading">
              <HugeIcon icon={Menu01Icon} />
            </MobileTopBarAction>
          }
        />
        <MobileTopBarContent>Profile</MobileTopBarContent>
      </>,
    );

    const header = screen.getByRole("banner");
    expect(header).toHaveAttribute("data-mobile-top-bar");
    expect(header).toHaveClass(
      "bg-background/95",
      "supports-[backdrop-filter]:bg-background/65",
      "backdrop-blur-2xl",
      "backdrop-saturate-150",
      "h-[calc(env(safe-area-inset-top,0px)+2.75rem)]",
    );
    expect(screen.getByRole("main")).toHaveClass(
      "pt-[calc(env(safe-area-inset-top,0px)+2.75rem)]",
      "scroll-pt-[calc(env(safe-area-inset-top,0px)+2.75rem)]",
      "tablet:pt-0",
    );
  });

  it("uses a 44px content row across screen, inline, and sheet placements", () => {
    const { rerender } = render(<MobileTopBar title="Screen" />);

    expect(screen.getByRole("banner").firstElementChild).toHaveClass(
      "h-11",
      "top-[env(safe-area-inset-top,0px)]",
    );

    rerender(<MobileTopBar title="Side page" placement="inline" />);

    expect(screen.getByRole("banner")).toHaveClass(
      "pt-[env(safe-area-inset-top,0px)]",
    );
    expect(screen.getByRole("banner").firstElementChild).toHaveClass("h-11");

    rerender(<MobileTopBar title="Sheet" placement="sheet" />);

    expect(screen.getByRole("banner")).toHaveAttribute("data-placement", "sheet");
    expect(screen.getByRole("banner").firstElementChild).toHaveClass("h-11");
  });

  it("uses the same glass action for buttons and links", () => {
    const onClick = vi.fn();
    render(
      <>
        <MobileTopBarAction
          aria-label="Open menu"
          edge="leading"
          onClick={onClick}
        >
          <HugeIcon icon={Menu01Icon} />
        </MobileTopBarAction>
        <MobileTopBarAction asChild edge="trailing">
          <a href="#notifications">Notifications</a>
        </MobileTopBarAction>
      </>,
    );

    const button = screen.getByRole("button", { name: "Open menu" });
    expect(button).toHaveClass("size-11", "text-foreground");
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveClass(
      "size-11",
      "text-foreground",
    );

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
