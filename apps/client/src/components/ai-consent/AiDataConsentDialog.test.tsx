import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiDataConsentDialog } from "./AiDataConsentDialog";

const mocks = vi.hoisted(() => ({
  consentOptions: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/api/ai-data-consent", () => ({
  useAiDataConsent: (options?: { enabled?: boolean }) => {
    mocks.consentOptions(options);
    return {
      data: {
        state: "UNDECIDED",
        granted: false,
        promptRequired: true,
        required: true,
        version: "test-v3",
        provider: "deepseek",
        recipient: "DeepSeek",
        decidedAt: null,
      },
      isLoading: false,
    };
  },
  useUpdateAiDataConsent: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

const prevSelfHost = process.env.NEXT_PUBLIC_SELF_HOST_MODE;
const prevDesktop = window.trainingloadDesktop;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  if (prevSelfHost === undefined) delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
  else process.env.NEXT_PUBLIC_SELF_HOST_MODE = prevSelfHost;
  if (prevDesktop === undefined) delete window.trainingloadDesktop;
  else window.trainingloadDesktop = prevDesktop;
});

describe("AiDataConsentDialog Cloud vs Self-host/Desktop", () => {
  it("renders Cloud consent dialog with disclosure when open in Cloud mode", () => {
    delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
    delete window.trainingloadDesktop;
    const queryClient = new QueryClient();
    queryClient.setQueryData(["runtime-capabilities"], {
      deployment: "managed",
      aiDataConsentRequired: true,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AiDataConsentDialog
          open
          source="HOME_REMINDER"
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("title")).toBeVisible();
    expect(screen.getByText("DeepSeek")).toBeVisible();
    expect(mocks.consentOptions).toHaveBeenCalledWith({ enabled: true });
  });

  it("never renders AiDataConsentDialog in Self-host mode even if open=true", () => {
    process.env.NEXT_PUBLIC_SELF_HOST_MODE = "core-local";
    const queryClient = new QueryClient();
    queryClient.setQueryData(["runtime-capabilities"], {
      deployment: "self-host",
      aiDataConsentRequired: false,
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AiDataConsentDialog
          open
          source="HOME_REMINDER"
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByText("title")).toBeNull();
    expect(screen.queryByText("DeepSeek")).toBeNull();
    expect(mocks.consentOptions).toHaveBeenCalledWith({ enabled: false });
  });

  it("never renders AiDataConsentDialog in Desktop personal mode even if open=true", () => {
    delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
    window.trainingloadDesktop = {
      schemaVersion: 1,
      runtimePlatform: "desktop",
      platform: "darwin",
    };

    render(
      <AiDataConsentDialog
        open
        source="COACH"
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.queryByText("title")).toBeNull();
    expect(screen.queryByText("DeepSeek")).toBeNull();
    expect(mocks.consentOptions).toHaveBeenCalledWith({ enabled: false });
  });
});
