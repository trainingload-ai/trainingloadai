import { afterEach, describe, expect, it, vi } from "vitest";
import { browserConsent } from "@shared/browser-consent";

const token = "phc_cookie_test";
const key = "__ph_opt_in_out_" + token;
const time = key + "_out_at";

function setup(initial: string[], host = "www.trainingload.ai") {
  let values = [...initial];
  const writes: string[] = [];
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
    removeItem: (name: string) => storage.delete(name),
  };
  vi.stubGlobal("window", { localStorage, location: { hostname: host } });
  vi.stubGlobal("document", {
    get cookie() {
      return values.join("; ");
    },
    // Simulate a policy that silently declines all cookie writes.
    set cookie(entry: string) {
      writes.push(entry);
    },
  });
  const sdk = { reset: vi.fn(), has_opted_out_capturing: () => false };
  return {
    sdk,
    writes,
    storage,
    consent: browserConsent(token),
    replace(next: string[]) {
      values = next;
    },
  };
}

describe("project consent storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resets once per consent change when the identity marker cannot be saved", () => {
    const { sdk, consent, replace } = setup([]);
    window.localStorage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(consent.sync(sdk)).toBe(true);
    replace([key + "=0", time + "=7"]);
    expect(consent.sync(sdk)).toBe(false);
    replace([key + "=1", time + "=7"]);
    expect(consent.sync(sdk)).toBe(true);
    expect(consent.sync(sdk)).toBe(true);
    expect(sdk.reset).toHaveBeenCalledExactlyOnceWith(true);
    expect(consent.stamp(sdk, {})).toEqual({});
  });

  it("does not treat an unreadable preference as permission", () => {
    const { sdk, consent } = setup([key + "=1"]);
    window.localStorage.getItem = () => {
      throw new Error("denied");
    };
    expect(consent.canInitialize()).toBe(false);
    expect(consent.sync(sdk)).toBe(false);
    expect(consent.stamp(sdk, {})).toBeNull();
  });

  it.each(["www.trainingload.ai", "app.trainingload.ai", "trainingload.ai"])(
    "keeps every denial when writes fail on %s",
    (host) => {
      for (const pair of [
        ["1", "0"],
        ["0", "1"],
        ["1", "false"],
        ["no", "1"],
      ]) {
        const { sdk, consent, writes, storage } = setup(
          pair.map((v) => key + "=" + v),
          host,
        );
        expect(consent.sync(sdk)).toBe(false);
        expect(consent.stamp(sdk, {})).toBeNull();
        storage.set(key, "0");
        expect(consent.canInitialize()).toBe(false);
        expect(storage.get(key)).toBe("0");
        expect(writes.some((entry) => /Max-Age=0/i.test(entry))).toBe(false);
      }
    },
  );

  it("uses the largest positive safe integer across duplicate withdrawal times", () => {
    const times = [
      "NaN",
      "5",
      "-4",
      "22",
      "2.2",
      "Infinity",
      "9007199254740992",
      "1e3",
      "99junk",
    ];
    const { sdk, consent, replace } = setup([]);
    const old = consent.stamp(sdk, {})!;
    const send = vi.fn();
    for (const order of [times, [...times].reverse()]) {
      replace(order.map((value) => time + "=" + value));
      expect(consent.epoch()).toBe("22");
      expect(consent.sync(sdk)).toBe(true);
      consent.guard(send, sdk)({ data: [old] });
    }
    expect(sdk.reset).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });
});
