import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BACKEND_CLIENT_IP_HEADER,
  BFF_INGRESS_CLIENT_IP_HEADER,
} from "@/lib/bff-upstream-headers";
import { PUBLIC_DEMO_TOKEN_COOKIE } from "@shared/public-demo-policy";

const runtimeMocks = vi.hoisted(() => ({
  isPublicDemoRequestHeaders: vi.fn((_headers?: Pick<Headers, "get">) => true),
}));

vi.mock("@/lib/server-api-base-url", () => ({
  getServerApiBaseUrl: () => "http://backend:3001",
}));

vi.mock("@/public-demo/public-demo-runtime", () => ({
  configuredPublicDemoHost: () => "demo.trainingload.ai",
  isPublicDemoBrowser: () => false,
  isPublicDemoRequestHeaders: (headers: Pick<Headers, "get">) =>
    runtimeMocks.isPublicDemoRequestHeaders(headers),
}));

import { proxyUpstream } from "@/lib/proxy-upstream";
import { fetchV2HomeDirect } from "./v2-home-server";
import {
  mintPublicDemoSessionServer,
  resetServerPublicDemoSessionState,
} from "./public-demo-session-server";

function demoSessionPayload(token: string, version = "v2-1.4.0-20261214") {
  return {
    code: 0,
    data: {
      token,
      datasetVersion: version,
      expiresAt: "2030-01-01T00:00:00.000Z",
      readOnly: true,
      subject: "demo_guest",
      capabilities: ["profile:read", "activities:read"],
      user: {
        id: "demo_guest",
        name: "Demo Athlete",
        email: null,
        emailVerified: false,
      },
    },
  };
}

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("server/BFF single-flight public demo session renewal", () => {
  beforeEach(() => {
    runtimeMocks.isPublicDemoRequestHeaders.mockReturnValue(true);
    resetServerPublicDemoSessionState();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetServerPublicDemoSessionState();
  });

  it("coalesces concurrent proxy 401s into one POST /demo/session and returns Set-Cookie", async () => {
    let demoSessionPosts = 0;
    const seenClientIps: Array<string | null> = [];
    let releaseDemoPost!: () => void;
    const demoPostGate = new Promise<void>((resolve) => {
      releaseDemoPost = resolve;
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url === "http://backend:3001/demo/session") {
        demoSessionPosts += 1;
        seenClientIps.push(headers.get(BACKEND_CLIENT_IP_HEADER));
        await demoPostGate;
        return jsonResponse(demoSessionPayload("fresh-demo-token"));
      }
      const cookie = headers.get("cookie") || "";
      if (!cookie.includes(`${PUBLIC_DEMO_TOKEN_COOKIE}=fresh-demo-token`)) {
        return jsonResponse(
          { error_code: "PUBLIC_DEMO_TOKEN_INVALID", message: "Invalid token" },
          401,
        );
      }
      return jsonResponse({ code: 0, data: { path: new URL(url).pathname } }, 200);
    });
    vi.stubGlobal("fetch", fetchMock);

    const requests = Array.from({ length: 12 }, (_, index) =>
      proxyUpstream(
        new NextRequest(`https://demo.trainingload.ai/api/proxy/endpoint-${index}`, {
          headers: {
            host: "demo.trainingload.ai",
            cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-v1-token`,
            [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.10",
            "x-forwarded-for": "203.0.113.10, 172.71.158.157",
          },
        }),
        [`endpoint-${index}`],
      ),
    );

    await vi.waitFor(() => {
      expect(demoSessionPosts).toBe(1);
    });
    releaseDemoPost();

    const responses = await Promise.all(requests);
    expect(demoSessionPosts).toBe(1);
    expect(seenClientIps).toEqual(["203.0.113.10"]);

    for (const [index, response] of responses.entries()) {
      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toContain(
        `${PUBLIC_DEMO_TOKEN_COOKIE}=fresh-demo-token`,
      );
      expect(await response.json()).toEqual({
        code: 0,
        data: { path: `/endpoint-${index}` },
      });
    }

    // A subsequent /api/public-demo/session request carrying the same stale cookie
    // within the short coalescing window also reuses the minted token.
    const followUp = await mintPublicDemoSessionServer(
      new Headers({
        cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-v1-token`,
        [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.10",
      }),
    );
    expect(followUp).toMatchObject({
      ok: true,
      coalesced: true,
      session: { token: "fresh-demo-token" },
    });
    expect(demoSessionPosts).toBe(1);
  });

  it("keeps different visitor IPs isolated and forwards each visitor's trusted ingress IP", async () => {
    const seenClientIps: Array<string | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        seenClientIps.push(headers.get(BACKEND_CLIENT_IP_HEADER));
        expect(headers.has("x-forwarded-for")).toBe(false);
        return jsonResponse(
          demoSessionPayload(`token-for-${headers.get(BACKEND_CLIENT_IP_HEADER)}`),
        );
      }),
    );

    const [visitorA, visitorB] = await Promise.all([
      mintPublicDemoSessionServer(
        new Headers({
          cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-shared`,
          [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.10",
        }),
      ),
      mintPublicDemoSessionServer(
        new Headers({
          cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-shared`,
          [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.20",
        }),
      ),
    ]);

    expect(visitorA.ok && visitorA.session.token).toBe("token-for-203.0.113.10");
    expect(visitorB.ok && visitorB.session.token).toBe("token-for-203.0.113.20");
    expect(seenClientIps.sort()).toEqual(["203.0.113.10", "203.0.113.20"]);
  });

  it("suppresses proxy retry storms via cooldown when backend returns 429", async () => {
    let demoSessionPosts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "http://backend:3001/demo/session") {
          demoSessionPosts += 1;
          return jsonResponse({ message: "ThrottlerException" }, 429, {
            "retry-after": "5",
          });
        }
        return jsonResponse({ error_code: "PUBLIC_DEMO_TOKEN_INVALID" }, 401);
      }),
    );

    const makeRequest = () =>
      proxyUpstream(
        new NextRequest("https://demo.trainingload.ai/api/proxy/plans/active", {
          headers: {
            host: "demo.trainingload.ai",
            cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-v1`,
            [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.30",
          },
        }),
        ["plans", "active"],
      );

    const first = await makeRequest();
    expect(first.status).toBe(401);
    expect(demoSessionPosts).toBe(1);

    // Second automatic proxy 401 within cooldown must not hammer POST /demo/session.
    const second = await makeRequest();
    expect(second.status).toBe(401);
    expect(demoSessionPosts).toBe(1);
  });

  it("renews a stale demo cookie once during SSR fetchV2HomeDirect and retries cleanly", async () => {
    let demoSessionPosts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        if (url === "http://backend:3001/demo/session") {
          demoSessionPosts += 1;
          return jsonResponse(demoSessionPayload("ssr-fresh-token"));
        }
        const cookie = headers.get("cookie") || "";
        if (!cookie.includes(`${PUBLIC_DEMO_TOKEN_COOKIE}=ssr-fresh-token`)) {
          return jsonResponse({ error_code: "PUBLIC_DEMO_TOKEN_INVALID" }, 401);
        }
        if (url.includes("/users/profile")) {
          return jsonResponse({
            data: { id: "demo_guest", timezone: "UTC", preferredSports: ["RUN"], ftp: 280 },
          });
        }
        if (url.includes("/users/settings")) {
          return jsonResponse({ data: { UNIT_SYSTEM: "metric" } });
        }
        return jsonResponse({ data: null });
      }),
    );

    const home = await fetchV2HomeDirect(
      new Headers({
        host: "demo.trainingload.ai",
        cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=stale-ssr-token`,
        [BFF_INGRESS_CLIENT_IP_HEADER]: "203.0.113.40",
      }),
      "zh",
    );

    expect(demoSessionPosts).toBe(1);
    expect(home.sportProfiles?.RUN?.ftp).toBe(280);
  });

  it("never triggers demo session renewal on non-demo hosts or in Self-host mode", async () => {
    runtimeMocks.isPublicDemoRequestHeaders.mockReturnValue(false);
    let demoSessionPosts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("/demo/session")) {
          demoSessionPosts += 1;
        }
        return jsonResponse({ message: "Unauthorized" }, 401);
      }),
    );

    const response = await proxyUpstream(
      new NextRequest("https://app.trainingload.ai/api/proxy/plans/active", {
        headers: { host: "app.trainingload.ai" },
      }),
      ["plans", "active"],
    );

    expect(response.status).toBe(401);
    expect(demoSessionPosts).toBe(0);
  });
});
