import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/server-api-base-url", () => ({
  getServerApiBaseUrl: () => "http://127.0.0.1:3001",
}));

vi.mock("@/lib/bff-upstream-headers", () => ({
  buildBffServiceHeaders: (
    _incoming: Headers,
    extra: Record<string, string>,
  ) => extra,
}));

describe("POST /api/ai-coach-v2", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards a valid caseId from request body to NestJS /ai/coach/ui", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("data: {}\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      }),
    );

    const response = await POST(
      new Request("http://localhost:3000/api/ai-coach-v2?sid=sid-1&lang=zh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 2,
          runCommand: { kind: "start", requestId: "req-1" },
          caseId: "case_high-concern:123",
          message: {
            id: "msg-1",
            role: "user",
            parts: [{ type: "text", text: "膝盖有点不舒服" }],
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const forwarded = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(forwarded.caseId).toBe("case_high-concern:123");
    expect(forwarded.sid).toBe("sid-1");
  });

  it("forwards caseId from query string even when branchId is present and ignores invalid values", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("data: {}\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      }),
    );

    await POST(
      new Request(
        "http://localhost:3000/api/ai-coach-v2?sid=sid-2&branchId=branch-1&caseId=case-query-42",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 2,
            runCommand: { kind: "start", requestId: "req-2" },
            caseId: "case-body-ignored",
            message: {
              id: "msg-2",
              role: "user",
              parts: [{ type: "text", text: "继续评估" }],
            },
          }),
        },
      ),
    );

    const firstForwarded = JSON.parse(
      String(fetchSpy.mock.calls[0][1]?.body),
    ) as Record<string, unknown>;
    expect(firstForwarded.branchId).toBe("branch-1");
    expect(firstForwarded.caseId).toBe("case-query-42");

    await POST(
      new Request("http://localhost:3000/api/ai-coach-v2?sid=sid-3", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 2,
          runCommand: { kind: "start", requestId: "req-3" },
          caseId: "bad id with spaces;drop",
          message: {
            id: "msg-3",
            role: "user",
            parts: [{ type: "text", text: "普通提问" }],
          },
        }),
      }),
    );

    const secondForwarded = JSON.parse(
      String(fetchSpy.mock.calls[1][1]?.body),
    ) as Record<string, unknown>;
    expect(secondForwarded).not.toHaveProperty("caseId");
  });
});
