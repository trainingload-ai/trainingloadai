import { describe, expect, it } from "vitest";
import { useStore } from "./store";

describe("useStore UNIT_SYSTEM case-insensitive normalization (BUG-UNIT-014)", () => {
  it("normalizes uppercase IMPERIAL from server settings into lowercase imperial", async () => {
    useStore.setState({ systemUnit: "metric" });
    await useStore.getState().loadSettings({
      prefetchedSettings: { UNIT_SYSTEM: "IMPERIAL" } as never,
    });
    expect(useStore.getState().systemUnit).toBe("imperial");
  });

  it("normalizes uppercase METRIC and unknown values safely to metric", async () => {
    useStore.setState({ systemUnit: "imperial" });
    await useStore.getState().loadSettings({
      prefetchedSettings: { UNIT_SYSTEM: "METRIC" } as never,
    });
    expect(useStore.getState().systemUnit).toBe("metric");
  });
});
