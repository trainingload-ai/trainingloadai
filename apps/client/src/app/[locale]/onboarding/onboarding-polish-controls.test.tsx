import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../packages/messages/client-core/zh.json";
import enMessages from "../../../../../../packages/messages/client-core/en.json";
import { OnboardingProfileStep } from "./OnboardingProfileStep";
import { OnboardingGoalStep } from "./OnboardingGoalStep";

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/components/activities/LazyFileUploadDialog", () => ({
  LazyFileUploadDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger,
}));

vi.mock("@/components/ai-consent/AiDataConsentDisclosure", () => ({
  AiDataConsentDisclosure: () => <div data-testid="ai-consent-disclosure" />,
}));

describe("Onboarding Step 2 localized physiology summary", () => {
  const baseProps = {
    connectedProviders: ["intervals_icu"],
    hasUploadedImport: false,
    prefillAppliedCount: 3,
    preferredSports: ["RUN" as const],
    settingsDisabled: false,
    birthMonth: "",
    onToggleSport: vi.fn(),
    onUnitSystemChange: vi.fn(),
    onBirthMonthChange: vi.fn(),
    onHeightChange: vi.fn(),
    onWeightChange: vi.fn(),
    onMaxHRChange: vi.fn(),
    onRestHRChange: vi.fn(),
    onRunFtpChange: vi.fn(),
    onCyclingFtpChange: vi.fn(),
    onQuickFitUploaded: vi.fn(),
  };

  it("renders full localized Chinese labels for populated metric fields", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <OnboardingProfileStep
          {...baseProps}
          unitSystem="metric"
          weight="69"
          height="176"
          maxHR="202"
          restHR="50"
          cyclingFtp="250"
          runFtp=""
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByTestId("onboarding-physiology-summary-pill").textContent,
    ).toBe("体重 69 kg · 身高 176 cm · 最大心率 202 · 静息心率 50 · FTP 250 W");
  });

  it("renders localized English labels with imperial units when imperial is selected", () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <OnboardingProfileStep
          {...baseProps}
          unitSystem="imperial"
          weight="152"
          height="69"
          maxHR="195"
          restHR=""
          cyclingFtp=""
          runFtp="280"
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByTestId("onboarding-physiology-summary-pill").textContent,
    ).toBe("Weight 152 lb · Height 69 in · Max HR 195 · FTP 280 W");
  });
});

describe("Onboarding Step 3 shadcn Target Race controls", () => {
  it("renders shadcn Select trigger and Calendar Popover date trigger with clear button", async () => {
    const user = userEvent.setup();
    const onTargetRaceChange = vi.fn();

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <OnboardingGoalStep
          primaryGoals={["upcoming_race"]}
          freeTextNote=""
          targetRace={{
            title: "上海半程马拉松",
            sportType: "RUN",
            startDate: "2026-10-18",
            distanceKm: "21.1",
            targetTime: "1:45:00",
          }}
          isSelfHost={false}
          selfHostAiEnabled={true}
          aiConsentRecipient="OpenAI"
          onToggleGoal={vi.fn()}
          onFreeTextNoteChange={vi.fn()}
          onTargetRaceChange={onTargetRaceChange}
          onSelfHostAiConfigured={vi.fn()}
          onSelfHostAiPendingChange={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    // No native <select> element should remain in Target Race form
    expect(document.querySelector("select#onboarding-race-sport")).toBeNull();
    const sportTrigger = screen.getByTestId("onboarding-race-sport-trigger");
    expect(sportTrigger.getAttribute("role")).toBe("combobox");

    const dateTrigger = screen.getByTestId("onboarding-race-date-trigger");
    expect(dateTrigger.textContent).toContain("2026-10-18");

    await user.click(dateTrigger);
    const clearButton = await screen.findByRole("button", { name: "清除日期" });
    await user.click(clearButton);
    expect(onTargetRaceChange).toHaveBeenCalledWith({ startDate: "" });
  });
});
