import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSheet } from "./MobileSheet";
import { useContext, useEffect, useState } from "react";
import { MobileSheetNavigationContext } from "./mobile-sheet-navigation";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

const originalInnerWidth = window.innerWidth;

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 390,
  });
});

afterAll(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalInnerWidth,
  });
});

describe("MobileSheet", () => {
  it("restores focus when a returning page's trigger loads asynchronously", async () => {
    function DeferredTrigger() {
      const navigation = useContext(MobileSheetNavigationContext)!;
      const [ready, setReady] = useState(false);
      useEffect(() => {
        let active = true;
        void Promise.resolve().then(() => {
          if (active) setReady(true);
        });
        return () => {
          active = false;
        };
      }, []);
      return ready ? (
        <button
          type="button"
          data-sheet-page-trigger="log-strength"
          onClick={() =>
            navigation.openPage({
              title: "Log strength",
              returnFocusKey: "log-strength",
              content: (
                <button type="button" onClick={navigation.back}>
                  Back to course
                </button>
              ),
            })
          }
        >
          Log strength
        </button>
      ) : (
        <p>Loading course</p>
      );
    }
    render(
      <MobileSheet open onOpenChange={vi.fn()} title="Course details">
        <DeferredTrigger />
      </MobileSheet>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Log strength" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to course" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Log strength" }),
      ).toHaveFocus(),
    );
  });

  it("renders an explicit top-right close action", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <MobileSheet open onOpenChange={onOpenChange} title="Day details">
        <p>Sheet content</p>
      </MobileSheet>,
    );

    expect(
      await screen.findByRole("heading", { name: "Day details" }),
    ).toBeVisible();
    expect(screen.getByRole("dialog")).toHaveClass(
      "bg-popover",
      "text-popover-foreground",
      "overscroll-contain",
    );
    await user.click(screen.getByRole("button", { name: "close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("uses the shared canvas for grouped My sidebar pages", async () => {
    render(
      <MobileSheet
        open
        onOpenChange={vi.fn()}
        title="Profile"
        backgroundVariant="grouped"
      >
        <p>Grouped content</p>
      </MobileSheet>,
    );

    expect(await screen.findByRole("dialog")).toHaveClass(
      "bg-background",
      "text-foreground",
    );
  });
});
