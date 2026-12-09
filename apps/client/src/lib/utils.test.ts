import { describe, expect, it } from "vitest";

import { cn } from "@/lib/utils";

describe("cn mobile typography", () => {
  it("keeps semantic mobile font sizes beside text colors", () => {
    expect(cn("text-mobile-control", "text-foreground")).toBe(
      "text-mobile-control text-foreground",
    );
    expect(cn("text-mobile-caption", "text-muted-foreground")).toBe(
      "text-mobile-caption text-muted-foreground",
    );
  });

  it("still lets a later semantic font size override an earlier one", () => {
    expect(cn("text-mobile-caption", "text-mobile-body")).toBe(
      "text-mobile-body",
    );
  });

  it("keeps the desktop fallback separate from the mobile font size", () => {
    expect(
      cn(
        "text-mobile-unit pc:text-[10px]",
        "font-medium text-muted-foreground",
      ),
    ).toBe(
      "text-mobile-unit pc:text-[10px] font-medium text-muted-foreground",
    );
  });
});

describe("cn semantic Plan A scale and shadows", () => {
  it("preserves text-primary-foreground when semantic text-caption is merged", () => {
    expect(
      cn(
        "bg-primary text-primary-foreground text-sm",
        "h-9 gap-1 px-3 text-caption",
      ),
    ).toBe("bg-primary text-primary-foreground h-9 gap-1 px-3 text-caption");
  });

  it("preserves text-body beside text-muted-foreground", () => {
    expect(cn("text-body font-medium", "text-muted-foreground")).toBe(
      "text-body font-medium text-muted-foreground",
    );
  });

  it("lets a later semantic size override an earlier one while keeping color", () => {
    expect(cn("text-caption text-foreground", "text-body")).toBe(
      "text-foreground text-body",
    );
  });

  it("merges semantic shadow tokens with shadow-none cleanly", () => {
    expect(cn("shadow-card", "shadow-none")).toBe("shadow-none");
    expect(cn("shadow-popover", "shadow-card")).toBe("shadow-card");
  });
});
