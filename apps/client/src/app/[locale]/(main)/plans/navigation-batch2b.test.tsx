import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

const {
  mockOpenWithPrompt,
  mockReplace,
  mockPush,
  mockIsMobileViewport,
  mockGetPreview,
  mockImportVdot,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockOpenWithPrompt: vi.fn(),
  mockReplace: vi.fn(),
  mockPush: vi.fn(),
  mockIsMobileViewport: vi.fn(() => false),
  mockGetPreview: vi.fn(),
  mockImportVdot: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "vdot-token-123" }),
  useSearchParams: () => new URLSearchParams("sport=run&distance=10k"),
}));

vi.mock("next-intl", async () => {
  const { readFileSync: readJson } = await import("node:fs");
  const pathMod = await import("node:path");
  const zhJson = JSON.parse(
    readJson(
      pathMod.resolve(process.cwd(), "../../packages/messages/client-core/zh.json"),
      "utf8",
    ),
  );
  return {
    useLocale: () => "zh",
    useTranslations: (namespace?: string) => {
      const resolve = (obj: Record<string, unknown>, keyPath: string) =>
        keyPath.split(".").reduce<unknown>((acc, part) => {
          if (acc && typeof acc === "object") {
            return (acc as Record<string, unknown>)[part];
          }
          return undefined;
        }, obj);
      const base = namespace
        ? (resolve(zhJson, namespace) as Record<string, unknown>)
        : zhJson;
      return (key: string, values?: Record<string, string>) => {
        const raw = resolve(base, key);
        if (typeof raw !== "string") return key;
        if (!values) return raw;
        return Object.entries(values).reduce(
          (text, [k, v]) => text.replaceAll(`{${k}}`, v),
          raw,
        );
      };
    },
  };
});

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  redirect: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: (...args: unknown[]) => mockToastSuccess(...args) },
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => {},
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    // Return a fresh object identity every render to simulate store updates
    openWithPrompt: (...args: unknown[]) => mockOpenWithPrompt(...args),
  }),
}));

vi.mock("@/components/coach-panel/coach-viewport", () => ({
  isMobileCoachViewport: () => mockIsMobileViewport(),
}));

vi.mock("@/api/plans", () => ({
  getVdotPlanImportPreview: (...args: unknown[]) => mockGetPreview(...args),
  importVdotPlanDraft: (...args: unknown[]) => mockImportVdot(...args),
}));

import RetiredPlanCreateRedirectPage from "./create/page";
import { buildRetiredPlanCreatePrompt } from "./create/retired-plan-create-prompt";
import VdotPlanImportPage from "./import/[token]/page";
import { getVdotPlanImportCopy } from "@/lib/vdot-plan-import-content";

describe("Rollout, templates, and navigation batch 2B (RO01A, NV01A, NV02, NV03, NV05, NV06)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobileViewport.mockReturnValue(false);
  });

  describe("NV03: /plans/create executes handoff once without React #185 loop", () => {
    it("desktop invokes openWithPrompt once and replaces to /calendar even across rerenders", () => {
      const { rerender } = render(<RetiredPlanCreateRedirectPage />);
      rerender(<RetiredPlanCreateRedirectPage />);
      rerender(<RetiredPlanCreateRedirectPage />);

      expect(mockOpenWithPrompt).toHaveBeenCalledTimes(1);
      expect(mockOpenWithPrompt.mock.calls[0]?.[0]).toMatchObject({
        intent: "plan_builder",
      });
      expect(mockOpenWithPrompt.mock.calls[0]?.[0]?.prompt).toBe(
        buildRetiredPlanCreatePrompt("zh", { sport: "run", distance: "10k" }),
      );
      expect(mockOpenWithPrompt.mock.calls[0]?.[0]?.prompt).toContain("跑步 / 10k");
      expect(mockOpenWithPrompt.mock.calls[0]?.[0]?.prompt).not.toContain("主计划");
      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith("/calendar");
    });

    it("localizes retired /plans/create prompts across all 10 locales without primary-plan jargon", () => {
      const locales = ["en", "zh", "zh-hant", "ja", "ko", "de", "fr", "es", "pt-BR", "it"];
      const repoRoot = path.resolve(process.cwd(), "../..");
      for (const locale of locales) {
        const json = JSON.parse(
          readFileSync(
            path.join(repoRoot, "packages/messages/client-core", `${locale}.json`),
            "utf8",
          ),
        );
        const expectedWithDetails = json.AiCoachPage.retiredPlanCreate.withDetails.replace(
          "{details}",
          `${json.AiCoachPage.retiredPlanCreate.sports.run} / 10k`,
        );
        const prompt = buildRetiredPlanCreatePrompt(locale, {
          sport: "run",
          distance: "10k",
        });
        expect(prompt).toBe(expectedWithDetails);
        expect(prompt).not.toContain("主计划");
        expect(prompt).not.toContain("主計畫");
        expect(prompt.toLowerCase()).not.toContain("primary training plan");
        expect(buildRetiredPlanCreatePrompt(locale)).toBe(
          json.AiCoachPage.retiredPlanCreate.generic,
        );
      }
      expect(buildRetiredPlanCreatePrompt("zh-hant", { sport: "swimming" })).toContain("游泳");
      expect(buildRetiredPlanCreatePrompt("ja", { sport: "run" })).toContain("ランニング");
    });

    it("narrow viewport uses navigationMode=replace once to prevent back-button loop", () => {
      mockIsMobileViewport.mockReturnValue(true);
      const { rerender } = render(<RetiredPlanCreateRedirectPage />);
      rerender(<RetiredPlanCreateRedirectPage />);

      expect(mockOpenWithPrompt).toHaveBeenCalledTimes(1);
      expect(mockOpenWithPrompt.mock.calls[0]?.[0]).toMatchObject({
        intent: "plan_builder",
        navigationMode: "replace",
      });
      expect(mockPush).not.toHaveBeenCalled();
    });
  });

  describe("NV01A + NV02: VDOT import page uses append-to-primary copy and navigates to imported first date", () => {
    it("removes draft-creation promises across en, zh, zh-hant copy", () => {
      for (const locale of ["en", "zh", "zh-hant"]) {
        const copy = getVdotPlanImportCopy(locale);
        expect(copy.confirm.toLowerCase()).not.toContain("draft");
        expect(copy.confirm).not.toContain("草稿");
        expect(copy.draftNote).not.toContain("DRAFT");
        expect(copy.draftNote).not.toContain("草稿");
      }
    });

    it("navigates to imported start date (not primary plan anchor) and shows overlap toast", async () => {
      mockGetPreview.mockResolvedValue({
        summary: {
          title: "12W 10K",
          goal: "10K",
          vdot: 52,
          periodWeeks: 12,
          workoutCount: 60,
          startDate: "2027-01-04",
          generatedAt: "2026-12-13T00:00:00.000Z",
        },
        draft: {
          paceSnapshot: {
            zones: {
              E: { fastSecPerKm: 310, slowSecPerKm: 340 },
              M: { fastSecPerKm: 280, slowSecPerKm: 290 },
              T: { fastSecPerKm: 255, slowSecPerKm: 265 },
              I: { fastSecPerKm: 230, slowSecPerKm: 240 },
              R: { fastSecPerKm: 215, slowSecPerKm: 225 },
            },
          },
          weeks: [],
          workouts: [],
          validation: { warnings: [] },
        },
      });
      mockImportVdot.mockResolvedValue({
        plan: { id: "primary-1", startDate: "2026-12-07", status: "ACTIVE" },
        addedCount: 60,
        workoutIds: ["w1"],
        overlappedDates: ["2027-01-04"],
      });

      const { getByRole, queryByText } = render(<VdotPlanImportPage />);
      await waitFor(() => {
        expect(getByRole("button", { name: "追加到当前训练计划" })).toBeTruthy();
      });
      expect(queryByText("GENERATED · DRAFT")).toBeNull();

      fireEvent.click(getByRole("button", { name: "追加到当前训练计划" }));
      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith("/calendar?date=2027-01-04");
      });
      expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    });
  });

  describe("RO01A + NV05 + NV06: 10-locale template copy and docs contract", () => {
    const repoRoot = path.resolve(process.cwd(), "../..");

    it("10 client-core locale files do not promise draft plan creation on PlanTemplateDetail", () => {
      const locales = ["en", "zh", "zh-hant", "ja", "ko", "de", "fr", "es", "it", "pt-BR"];
      for (const locale of locales) {
        const json = JSON.parse(
          readFileSync(
            path.join(repoRoot, "packages/messages/client-core", `${locale}.json`),
            "utf8",
          ),
        );
        expect(json.PlanTemplateDetail.createDraft).not.toMatch(/draft|草稿|下書き|초안|Entwurf|brouillon|borrador|bozza|rascunho/i);
      }
    });

    it("docs screenshot manifest no longer points analysis-hub-tools to dead /analysis route (NV05)", () => {
      const manifest = JSON.parse(
        readFileSync(
          path.join(repoRoot, "apps/docs/content/screenshots/manifest.json"),
          "utf8",
        ),
      );
      const entry = manifest.captures.find((s: any) => s.id === "analysis-hub-tools");
      expect(entry).toBeDefined();
      expect(entry.route).toBe("/?section=pmc");
    });

    it("docs llms-catalog and guides reflect single primary plan without multi-plan draft activation (NV06)", () => {
      const catalog = readFileSync(
        path.join(repoRoot, "apps/docs/src/lib/llms-catalog.ts"),
        "utf8",
      );
      expect(catalog).not.toContain("Activate, pause, finish, or cancel a plan");
      expect(catalog).toContain("single primary training plan");
    });
  });
});
