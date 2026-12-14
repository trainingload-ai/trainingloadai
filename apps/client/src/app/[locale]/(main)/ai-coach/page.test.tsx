import type { ReactElement } from "react";
import type { DehydratedState } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CoachMessageRow } from "@/api/ai-coach";
import { queryKeys } from "@/lib/query-keys";
import type { AiCoachPageServerData } from "@/server/ai-coach-server";

const { mockHeaders, mockGetLocale, mockFetchAiCoachPageServerData } =
  vi.hoisted(() => ({
    mockHeaders: vi.fn(),
    mockGetLocale: vi.fn(),
    mockFetchAiCoachPageServerData: vi.fn(),
  }));

vi.mock("next/headers", () => ({
  headers: () => mockHeaders(),
}));

vi.mock("next-intl/server", () => ({
  getLocale: () => mockGetLocale(),
}));

vi.mock("@/server/ai-coach-server", () => ({
  fetchAiCoachPageServerData: (...args: unknown[]) =>
    mockFetchAiCoachPageServerData(...args),
}));

vi.mock("./ai-coach-client-loader", () => ({
  AiCoachClientLoader: () => null,
}));

vi.mock("./coach-page-skeleton", () => ({
  AiCoachPageSkeleton: () => null,
}));

import AiCoachPage from "./page";

const SAMPLE_MESSAGES: CoachMessageRow[] = [
  {
    id: "msg-1",
    role: "user",
    content: "How did my tempo run look?",
    createdAt: "2026-12-14T08:00:00.000Z",
  },
];

async function renderServerChild(serverData: AiCoachPageServerData) {
  mockFetchAiCoachPageServerData.mockResolvedValue(serverData);

  const suspenseElement = AiCoachPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve({ sid: serverData.sid }),
  }) as ReactElement<{
    children: ReactElement<{
      params?: Promise<{ locale?: string }>;
      searchParams?: Promise<{ sid?: string | string[] }>;
    }>;
  }>;

  const asyncChild = suspenseElement.props.children;
  const asyncComponent = asyncChild.type as unknown as (
    props: typeof asyncChild.props,
  ) => Promise<
    ReactElement<{
      state: DehydratedState;
      children: ReactElement<{
        initialMessages?: CoachMessageRow[];
      }>;
    }>
  >;

  return asyncComponent(asyncChild.props);
}

describe("AiCoachPage SSR AI consent gate (ST-4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHeaders.mockResolvedValue(new Headers());
    mockGetLocale.mockResolvedValue("en");
  });

  it("dehydrates messages and passes initialMessages when aiDataConsent.granted is true", async () => {
    const boundary = await renderServerChild({
      sid: "sid-granted",
      runtimeCapabilities: undefined,
      aiDataConsent: {
        state: "GRANTED",
        granted: true,
        promptRequired: false,
        required: true,
        version: "2026-01",
        provider: "openai",
        recipient: "OpenAI",
        decidedAt: "2026-12-01T00:00:00.000Z",
      },
      sessions: undefined,
      messages: SAMPLE_MESSAGES,
    });

    const messageQuery = boundary.props.state.queries.find(
      (query) =>
        JSON.stringify(query.queryKey) ===
        JSON.stringify(queryKeys.aiCoach.messages("sid-granted")),
    );
    expect(messageQuery?.state.data).toEqual(SAMPLE_MESSAGES);
    expect(boundary.props.children.props.initialMessages).toEqual(
      SAMPLE_MESSAGES,
    );
  });

  it("omits dehydrated messages and initialMessages when aiDataConsent.granted is false", async () => {
    const boundary = await renderServerChild({
      sid: "sid-denied",
      runtimeCapabilities: undefined,
      aiDataConsent: {
        state: "DECLINED",
        granted: false,
        promptRequired: true,
        required: true,
        version: "2026-01",
        provider: "openai",
        recipient: "OpenAI",
        decidedAt: "2026-12-10T00:00:00.000Z",
      },
      sessions: undefined,
      messages: SAMPLE_MESSAGES,
    });

    const messageQuery = boundary.props.state.queries.find(
      (query) =>
        JSON.stringify(query.queryKey) ===
        JSON.stringify(queryKeys.aiCoach.messages("sid-denied")),
    );
    expect(messageQuery).toBeUndefined();
    expect(boundary.props.children.props.initialMessages).toBeUndefined();
  });

  it("omits dehydrated messages and initialMessages when aiDataConsent is undefined (e.g. 503)", async () => {
    const boundary = await renderServerChild({
      sid: "sid-unavailable",
      runtimeCapabilities: undefined,
      aiDataConsent: undefined,
      sessions: undefined,
      messages: SAMPLE_MESSAGES,
    });

    const messageQuery = boundary.props.state.queries.find(
      (query) =>
        JSON.stringify(query.queryKey) ===
        JSON.stringify(queryKeys.aiCoach.messages("sid-unavailable")),
    );
    expect(messageQuery).toBeUndefined();
    expect(boundary.props.children.props.initialMessages).toBeUndefined();
  });
});
