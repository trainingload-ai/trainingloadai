import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../../../packages/messages/client-core/zh.json";
import { UserProfileSportFields } from "./UserProfileSportFields";
import type { UserProfileSport } from "./user-profile-sport-fields-model";

vi.mock("@/api/use-zone-model-previews", () => ({
  useZoneModelPreviews: () => ({ data: undefined, isPending: false, isError: false }),
}));

afterEach(cleanup);

describe("UserProfileSportFields", () => {
  it.each<UserProfileSport>(["DEFAULT", "RUN", "CYCLING", "SWIM"])(
    "hides defaultVdotSource card on %s tab while preserving other run metrics",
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
    },
  );
});
