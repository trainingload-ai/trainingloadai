import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import de from "../../../../../../../../../packages/messages/client-core/de.json";
import en from "../../../../../../../../../packages/messages/client-core/en.json";
import es from "../../../../../../../../../packages/messages/client-core/es.json";
import fr from "../../../../../../../../../packages/messages/client-core/fr.json";
import itLocale from "../../../../../../../../../packages/messages/client-core/it.json";
import ja from "../../../../../../../../../packages/messages/client-core/ja.json";
import ko from "../../../../../../../../../packages/messages/client-core/ko.json";
import ptBR from "../../../../../../../../../packages/messages/client-core/pt-BR.json";
import zhHant from "../../../../../../../../../packages/messages/client-core/zh-hant.json";
import zh from "../../../../../../../../../packages/messages/client-core/zh.json";
import type { Activity } from "@/api/activities";
import { ActivitySessionRpeControl } from "./ActivitySessionRpeControl";

vi.mock("@/api/activity", () => ({
  updateActivitySessionRpe: vi.fn(),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateActivityDerivedCaches: vi.fn(),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

const LOCALE_EXPECTATIONS = [
  ["zh", zh, "体感"],
  ["zh-hant", zhHant, "體感"],
  ["en", en, "Effort"],
  ["ja", ja, "体感"],
  ["ko", ko, "체감"],
  ["de", de, "Gefühl"],
  ["es", es, "Sensación"],
  ["fr", fr, "Ressenti"],
  ["it", itLocale, "Sensazione"],
  ["pt-BR", ptBR, "Sensação"],
] as const;

function renderControl(
  locale: string,
  messages: Record<string, unknown>,
  props: {
    sessionRpe?: number | null;
    variant?: "chip" | "card";
    readOnly?: boolean;
  } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={messages}>
        <ActivitySessionRpeControl
          activity={
            {
              id: 1,
              hashId: "act-1",
              activityName: "Strength Session",
              sportType: "STRENGTH",
              sessionRpe: props.sessionRpe ?? 7,
            } as Activity
          }
          variant={props.variant}
          readOnly={props.readOnly}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe("ActivitySessionRpeControl localized feel/effort copy", () => {
  it.each(LOCALE_EXPECTATIONS)(
    "renders concise localized feel/effort labels without raw RPE in %s",
    (locale, messages, expectedTerm) => {
      const sessionRpeMessages = messages.ActivityDetail.sessionRpe;
      for (const [key, value] of Object.entries(sessionRpeMessages)) {
        expect(value, `${locale}.ActivityDetail.sessionRpe.${key}`).not.toMatch(
          /\bRPE\b/i,
        );
      }
      expect(sessionRpeMessages.chipLabel).toBe(expectedTerm);
      expect(sessionRpeMessages.label).toBe(expectedTerm);

      const { unmount } = renderControl(locale, messages, {
        sessionRpe: 7,
        variant: "chip",
      });
      expect(screen.getByText(expectedTerm)).toBeVisible();
      expect(
        screen.getByRole("combobox", { name: `${expectedTerm} 7` }),
      ).toBeVisible();
      expect(screen.queryByText(/\bRPE\b/i)).toBeNull();
      unmount();

      const readOnlyView = renderControl(locale, messages, {
        sessionRpe: 7,
        readOnly: true,
      });
      expect(screen.getByText(`${expectedTerm} 7/10`)).toBeVisible();
      expect(screen.queryByText(/\bRPE\b/i)).toBeNull();
      readOnlyView.unmount();

      renderControl(locale, messages, {
        sessionRpe: 7,
        variant: "card",
      });
      expect(screen.getByText(expectedTerm)).toBeVisible();
      expect(screen.queryByText(/\bRPE\b/i)).toBeNull();
    },
  );
});
