import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UserProfileLoadSourcesField } from "./UserProfileLoadSourcesField";
import { type LoadSource } from "./user-profile-sport-fields-model";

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

const OPTIONS: readonly { value: LoadSource; label: string }[] = [
  { value: "HEART_RATE", label: "心率" },
  { value: "POWER", label: "功率" },
  { value: "PACE", label: "配速" },
  { value: "SESSIONRPE", label: "主观强度 (RPE)" },
];

afterEach(() => {
  cleanup();
});

describe("UserProfileLoadSourcesField", () => {
  it("formats tile summary with › instead of <", () => {
    render(
      <UserProfileLoadSourcesField
        title="负荷计算优先级"
        description="用于训练负荷取值顺序；留空则默认 心率 › 功率 › 配速 › 主观强度 (RPE)。"
        placeholder="心率 › 功率 › 配速 › 主观强度 (RPE)"
        cancelLabel="取消"
        saveLabel="保存"
        options={OPTIONS}
        value={["HEART_RATE", "PACE", "SESSIONRPE"]}
        onSave={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /负荷计算优先级/ });
    expect(trigger.textContent).toContain("心率 › 配速 › 主观强度 (RPE)");
    expect(trigger.textContent).not.toContain("<");
  });

  it("pins selected items on top in priority order, sinks unchecked items below, and has no misleading gray highlight", () => {
    const onSave = vi.fn();
    render(
      <UserProfileLoadSourcesField
        title="负荷计算优先级"
        description="desc"
        placeholder="心率 › 功率 › 配速 › 主观强度 (RPE)"
        cancelLabel="取消"
        saveLabel="保存"
        options={OPTIONS}
        value={["PACE", "HEART_RATE"]}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /负荷计算优先级/ }));

    const getOrderedButtons = () =>
      Array.from(
        screen.getByRole("dialog").querySelectorAll("button[data-load-source]"),
      );

    // Selected items (PACE=1, HEART_RATE=2) pinned at top; unselected (POWER, SESSIONRPE) below in default order.
    expect(
      getOrderedButtons().map((el) => el.getAttribute("data-load-source")),
    ).toEqual(["PACE", "HEART_RATE", "POWER", "SESSIONRPE"]);
    expect(
      getOrderedButtons().map((el) => el.getAttribute("aria-pressed")),
    ).toEqual(["true", "true", "false", "false"]);

    // Enabled items elevate as borderless cards; disabled items stay sunken on the surface.
    for (const button of getOrderedButtons()) {
      const pressed = button.getAttribute("aria-pressed") === "true";
      if (pressed) {
        expect(button.className).toContain("bg-card");
        expect(button.className).toContain("shadow-card");
      } else {
        expect(button.className).toContain("bg-transparent");
      }
      expect(button.className).not.toContain("bg-neutral-200");
    }

    // Unchecking PACE sinks it below selected HEART_RATE in default unselected order (POWER, PACE, SESSIONRPE).
    fireEvent.click(getOrderedButtons()[0]);
    expect(
      getOrderedButtons().map((el) => el.getAttribute("data-load-source")),
    ).toEqual(["HEART_RATE", "POWER", "PACE", "SESSIONRPE"]);
    expect(
      getOrderedButtons().map((el) => el.getAttribute("aria-pressed")),
    ).toEqual(["true", "false", "false", "false"]);

    // Selecting SESSIONRPE pins it right behind HEART_RATE as rank #2.
    fireEvent.click(getOrderedButtons()[3]);
    expect(
      getOrderedButtons().map((el) => el.getAttribute("data-load-source")),
    ).toEqual(["HEART_RATE", "SESSIONRPE", "POWER", "PACE"]);

    // Saving commits the exact priority list.
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onSave).toHaveBeenCalledWith(["HEART_RATE", "SESSIONRPE"]);
  });

  it("renders unselected rows cleanly with no false selected state when value is empty", () => {
    render(
      <UserProfileLoadSourcesField
        title="负荷计算优先级"
        description="desc"
        placeholder="心率 › 功率 › 配速 › 主观强度 (RPE)"
        cancelLabel="取消"
        saveLabel="保存"
        options={OPTIONS}
        value={[]}
        onSave={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /负荷计算优先级/ }));
    const buttons = Array.from(
      screen.getByRole("dialog").querySelectorAll("button[data-load-source]"),
    );

    expect(
      buttons.map((el) => el.getAttribute("data-load-source")),
    ).toEqual(["HEART_RATE", "POWER", "PACE", "SESSIONRPE"]);
    for (const button of buttons) {
      expect(button.getAttribute("aria-pressed")).toBe("false");
      expect(button.getAttribute("data-selected")).toBe("false");
      expect(button.className).toContain("bg-transparent");
    }
  });
});

describe("loadSources i18n copy across all 10 locales", () => {
  const locales = [
    { code: "zh", heartRate: "心率", power: "功率" },
    { code: "en", heartRate: "Heart rate", power: "Power" },
    { code: "zh-hant", heartRate: "心率", power: "功率" },
    { code: "de", heartRate: "Herzfrequenz", power: "Leistung" },
    { code: "es", heartRate: "Frecuencia cardíaca", power: "Potencia" },
    { code: "fr", heartRate: "Fréquence cardiaque", power: "Puissance" },
    { code: "it", heartRate: "Frequenza cardiaca", power: "Potenza" },
    { code: "ja", heartRate: "心拍数", power: "パワー" },
    { code: "ko", heartRate: "심박수", power: "파워" },
    { code: "pt-BR", heartRate: "Frequência cardíaca", power: "Potência" },
  ] as const;

  it.each(locales)(
    "uses › and heart-rate-first default order in $code",
    ({ code, heartRate, power }) => {
      const messagesPath = resolve(
        process.cwd(),
        `../../packages/messages/client-core/${code}.json`,
      );
      const data = JSON.parse(readFileSync(messagesPath, "utf8"));
      const loadSources = data.UserProfile?.fields?.loadSources;
      expect(loadSources).toBeDefined();

      for (const field of ["placeholder", "description"] as const) {
        const text: string = loadSources[field];
        expect(text).toContain("›");
        expect(text).not.toContain("<");
        expect(text).toContain("RPE");
        const hrIdx = text.indexOf(heartRate);
        const powerIdx = text.indexOf(power);
        expect(hrIdx).toBeGreaterThanOrEqual(0);
        expect(powerIdx).toBeGreaterThan(hrIdx);
      }
    },
  );
});
