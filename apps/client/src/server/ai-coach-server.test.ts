import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fetchAiCoachPageServerData } from "./ai-coach-server";

describe("fetchAiCoachPageServerData", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prefetches runtime capabilities, ai consent, sidebar sessions, and ?sid messages in parallel", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.endsWith("/api/runtime/capabilities")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            deployment: "managed",
            mode: "managed",
            ready: true,
            startupErrors: [],
            startupWarnings: [],
            capabilities: {
              ai: {
                name: "ai",
                required: false,
                state: "enabled",
                provider: "openai",
                code: "OK",
                issues: [],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/ai/data-consent")) {
        return new Response(
          JSON.stringify({
            data: {
              state: "GRANTED",
              granted: true,
              promptRequired: false,
              required: true,
              version: "v1",
              provider: "openai",
              recipient: "OpenAI",
              decidedAt: "2026-12-01T00:00:00.000Z",
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/ai/coach/sessions?take=20&offset=0&kind=chat")) {
        return new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  id: "demo-week-review",
                  title: "Weekly Review",
                  updatedAt: "2026-12-10T00:00:00.000Z",
                  pinnedAt: null,
                  lastMessagePreview: "Great week",
                },
              ],
              nextOffset: null,
            },
          }),
          { status: 200 },
        );
      }
      if (
        url.includes(
          "/ai/coach/sessions/demo-week-review/messages?protocolVersion=2",
        )
      ) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "m-1",
                role: "assistant",
                content: "本周训练总结",
                createdAt: "2026-12-10T00:00:00.000Z",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const headers = new Headers({
      cookie: "better-auth.session_token=test-token",
      "x-lang": "zh",
    });

    const result = await fetchAiCoachPageServerData(headers, {
      sid: "demo-week-review",
      locale: "zh",
    });

    expect(requestedUrls).toHaveLength(4);
    expect(result.sid).toBe("demo-week-review");
    expect(result.runtimeCapabilities?.capabilities.ai.state).toBe("enabled");
    expect(result.aiDataConsent?.granted).toBe(true);
    expect(result.sessions?.items).toHaveLength(1);
    expect(result.messages).toHaveLength(1);
    expect(result.messages?.[0]?.content).toBe("本周训练总结");
  });

  it("maps 404 on newly allocated ?sid messages to an empty array and omits messages when sid is empty or placeholder", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/messages?protocolVersion=2")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url.endsWith("/api/runtime/capabilities")) {
        return new Response(JSON.stringify({ ready: true, capabilities: {} }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ data: null }), { status: 200 });
    });

    const headers = new Headers({
      cookie: "better-auth.session_token=test-token",
    });

    const newSession = await fetchAiCoachPageServerData(headers, {
      sid: "brand-new-sid",
    });
    expect(newSession.messages).toEqual([]);

    const placeholder = await fetchAiCoachPageServerData(headers, {
      sid: "default",
    });
    expect(placeholder.sid).toBe("");
    expect(placeholder.messages).toBeUndefined();
  });

  it("skips authenticated endpoints without a session cookie and degrades gracefully on upstream errors", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      requestedUrls.push(typeof input === "string" ? input : input.toString());
      throw new Error("network down");
    });

    const result = await fetchAiCoachPageServerData(new Headers(), {
      sid: "demo-week-review",
    });

    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).toContain("/api/runtime/capabilities");
    expect(result.runtimeCapabilities).toBeUndefined();
    expect(result.aiDataConsent).toBeUndefined();
    expect(result.sessions).toBeUndefined();
    expect(result.messages).toBeUndefined();
  });
});
