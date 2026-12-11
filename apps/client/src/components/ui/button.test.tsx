import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  adaptiveDialogFooterActionButtonClassName,
  adaptiveDialogFooterActionsClassName,
} from "./adaptive-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { Button, buttonVariants } from "./button";

afterEach(() => {
  cleanup();
});

describe("button size contract", () => {
  it("uses 32px desktop baseline for default and keeps 36px for control", () => {
    const defaultClasses = buttonVariants();
    expect(defaultClasses).toContain("h-8");
    expect(defaultClasses).toContain("px-3");
    expect(defaultClasses).toContain("pc:text-xs");
    expect(defaultClasses).toContain("rounded-control");
    expect(defaultClasses).not.toContain("h-9");

    const smClasses = buttonVariants({ size: "sm" });
    expect(smClasses).toContain("h-8");
    expect(smClasses).toContain("px-3");
    expect(smClasses).toContain("pc:text-xs");
    expect(smClasses).toContain("rounded-control");
    expect(smClasses).not.toContain("rounded-md");

    const controlClasses = buttonVariants({ size: "control" });
    expect(controlClasses).toContain("h-9");
    expect(controlClasses).toContain("px-4");
    expect(controlClasses).toContain("text-sm");
    expect(controlClasses).toContain("rounded-control");
  });

  it("converges dialog-action and touch variants to 32px desktop sizing with desktop radius", () => {
    const dialogAction = buttonVariants({ size: "dialog-action" });
    expect(dialogAction).toContain("h-11");
    expect(dialogAction).toContain("pc:h-8");
    expect(dialogAction).toContain("pc:min-h-8");
    expect(dialogAction).toContain("pc:px-3");
    expect(dialogAction).toContain("pc:text-xs");
    expect(dialogAction).toContain("pc:rounded-control");
    expect(dialogAction).not.toContain("sm:h-10");
    expect(dialogAction).not.toContain("sm:px-8");

    const dialogActionCompact = buttonVariants({
      size: "dialog-action-compact",
    });
    expect(dialogActionCompact).toContain("pc:h-8");
    expect(dialogActionCompact).toContain("pc:px-3");
    expect(dialogActionCompact).toContain("pc:text-xs");
    expect(dialogActionCompact).toContain("pc:rounded-control");
    expect(dialogActionCompact).not.toContain("sm:h-10");

    const touchSm = buttonVariants({ size: "touch-sm" });
    expect(touchSm).toContain("h-11");
    expect(touchSm).toContain("pc:h-8");
    expect(touchSm).toContain("pc:px-3");
    expect(touchSm).toContain("pc:text-xs");
    expect(touchSm).toContain("pc:rounded-control");

    const touch = buttonVariants({ size: "touch" });
    expect(touch).toContain("pc:h-9");
    expect(touch).toContain("pc:rounded-control");

    const iconEditor = buttonVariants({ size: "icon-editor" });
    expect(iconEditor).toContain("size-8");
    expect(iconEditor).not.toContain("sm:size-9");
  });

  it("aligns AdaptiveDialog footer actions right with auto-width buttons on PC", () => {
    expect(adaptiveDialogFooterActionsClassName).toContain("lg:justify-end");
    expect(adaptiveDialogFooterActionsClassName).toContain("lg:gap-2");
    expect(adaptiveDialogFooterActionsClassName).toContain("pc:justify-end");
    expect(adaptiveDialogFooterActionsClassName).toContain("pc:gap-2");
    expect(adaptiveDialogFooterActionButtonClassName).toContain("pc:flex-none");
    expect(adaptiveDialogFooterActionButtonClassName).toContain(
      "pc:basis-auto",
    );
  });

  it("defaults AlertDialogAction and AlertDialogCancel to touch-sm sizing", () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item</AlertDialogTitle>
            <AlertDialogDescription>Confirm removal</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const cancelButton = screen.getByRole("button", { name: "Cancel" });
    const confirmButton = screen.getByRole("button", { name: "Confirm" });

    for (const button of [cancelButton, confirmButton]) {
      expect(button.className).toContain("h-11");
      expect(button.className).toContain("pc:h-8");
      expect(button.className).toContain("pc:px-3");
      expect(button.className).toContain("pc:text-xs");
      expect(button.className).toContain("pc:rounded-control");
    }
  });

  it("renders Button with default 32px classes when size is omitted", () => {
    render(<Button type="button">Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.className).toContain("h-8");
    expect(button.className).toContain("pc:text-xs");
  });
});
