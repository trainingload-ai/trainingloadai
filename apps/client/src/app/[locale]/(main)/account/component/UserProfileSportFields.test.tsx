import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../../../packages/messages/client-core/zh.json";
import { useStore } from "@/lib/store";
import { UserProfileSportFields } from "./UserProfileSportFields";
import type { UserProfileSport } from "./user-profile-sport-fields-model";

const updateUserSettingMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@/api/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/settings")>();
  return {
    ...actual,
    updateUserSetting: updateUserSettingMock,
  };
});

vi.mock("@/api/use-zone-model-previews", () => ({
  useZoneModelPreviews: () => ({ data: undefined, isPending: false, isError: false }),
}));

beforeEach(() => {
  updateUserSettingMock.mockClear();
  useStore.setState({
    systemUnit: "metric",
    swimPoolLength: null,
    swimPoolLengthUnit: null,
  });
});

afterEach(cleanup);

describe("UserProfileSportFields", () => {
  it.each<UserProfileSport>(["DEFAULT", "RUN", "CYCLING", "SWIM"])(
    "hides defaultVdotSource card on %s tab while preserving sport-specific fields",
    (sport) => {
      render(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <UserProfileSportFields
            sport={sport}
            profile={{
              defaultVdotSource: "FACTOR",
              vo2maxCorrectionFactor: 1.0,
            }}
            commitLoadSources={vi.fn()}
            onAutoSave={vi.fn()}
            BaseMetricField={({ label }) => <div>{label}</div>}
            FitnessMetricField={({ label }) => <div>{label}</div>}
          />
        </NextIntlClientProvider>,
      );

      expect(
        screen.queryByText(messages.UserProfile.fields.defaultVdotSource.label),
      ).not.toBeInTheDocument();

      if (sport === "RUN") {
        expect(
          screen.getByText(
            messages.UserProfile.fields.vo2maxCorrectionFactor.label,
          ),
        ).toBeInTheDocument();
      }

      if (sport === "SWIM") {
        expect(
          screen.getByText(messages.UserProfile.fields.swimPoolLength.label),
        ).toBeInTheDocument();
        expect(screen.getByText("25m")).toBeInTheDocument();
      } else {
        expect(
          screen.queryByText(messages.UserProfile.fields.swimPoolLength.label),
        ).not.toBeInTheDocument();
      }
    },
  );

  it("saves user default swim pool length and unit from presets in the SWIM tab", async () => {
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <UserProfileSportFields
          sport="SWIM"
          profile={{}}
          commitLoadSources={vi.fn()}
          onAutoSave={vi.fn()}
          BaseMetricField={({ label }) => <div>{label}</div>}
          FitnessMetricField={({ label }) => <div>{label}</div>}
        />
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(messages.UserProfile.fields.swimPoolLength.label),
      }),
    );

    expect(
      screen.getByText(messages.UserProfile.fields.swimPoolLength.description),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "50m" }));
    fireEvent.click(screen.getByRole("button", { name: messages.UserProfile.save }));

    await waitFor(() => {
      expect(updateUserSettingMock).toHaveBeenCalledWith(
        "SWIM_POOL_LENGTH",
        "50",
      );
      expect(updateUserSettingMock).toHaveBeenCalledWith(
        "SWIM_POOL_LENGTH_UNIT",
        "METER",
      );
    });
    expect(useStore.getState().swimPoolLength).toBe(50);
    expect(useStore.getState().swimPoolLengthUnit).toBe("METER");
  });
});
