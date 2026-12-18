import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UserProfileSelectTileField } from "./UserProfileSelectTileField";

vi.mock("@/components/ui/adaptive-dialog", () => ({
  AdaptiveDialog: ({
    children,
    open,
    onOpenChange,
  }: {
    children: React.ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => (
    <div data-testid="adaptive-dialog" data-open={open ? "true" : "false"}>
      {React.Children.map(children, (child) => {
        if (!React.isValidElement<{ onOpenChange?: (open: boolean) => void }>(child)) {
          return child;
        }
        return React.cloneElement(child, {
          ...(child.props as Record<string, unknown>),
          __open: open,
          __onOpenChange: onOpenChange,
        } as Record<string, unknown>);
      })}
    </div>
  ),
  AdaptiveDialogTrigger: ({
    children,
    __onOpenChange,
  }: {
    children: React.ReactElement<{ onClick?: () => void }>;
    __onOpenChange?: (open: boolean) => void;
  }) =>
    React.cloneElement(children, {
      onClick: () => __onOpenChange?.(true),
    }),
  AdaptiveDialogContent: ({
    children,
    __open,
  }: {
    children: React.ReactNode;
    __open?: boolean;
  }) => (__open ? <div role="dialog">{children}</div> : null),
  AdaptiveDialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AdaptiveDialogTitle: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <h2 className={className}>{children}</h2>,
  AdaptiveDialogFooter: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  AdaptiveDialogClose: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  adaptiveDialogFooterActionButtonClassName: "",
  adaptiveDialogFooterActionsClassName: "",
}));

afterEach(cleanup);

describe("UserProfileSelectTileField", () => {
  const options = [
    { value: "JOE_FRIEL", label: "Joe Friel（阈值配速）" },
    { value: "JACK_DANIELS", label: "Jack Daniels（最大摄氧量）" },
  ] as const;

  it("renders borderless elevated selected option with trailing checkmark and flush-left unselected items", () => {
    const onSave = vi.fn();
    render(
      <UserProfileSelectTileField
        title="配速区间"
        currentValue="JACK_DANIELS"
        options={options}
        cancelLabel="取消"
        saveLabel="保存"
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /配速区间/ }));

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);

    const unselected = radios[0];
    const selected = radios[1];

    expect(unselected).toHaveAttribute("aria-checked", "false");
    expect(unselected.className).toContain("bg-transparent");
    expect(unselected.querySelector("svg")).toBeNull();

    expect(selected).toHaveAttribute("aria-checked", "true");
    expect(selected.className).toContain("bg-card");
    expect(selected.className).toContain("shadow-card");
    expect(selected.className).not.toContain("ring-1");
    expect(selected.className).not.toContain("border-");
    expect(selected.querySelector("svg")).toBeTruthy();

    // Selecting the first option updates radio state and saves cleanly.
    fireEvent.click(unselected);
    expect(unselected).toHaveAttribute("aria-checked", "true");
    expect(selected).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave).toHaveBeenCalledWith("JOE_FRIEL");
  });
});
