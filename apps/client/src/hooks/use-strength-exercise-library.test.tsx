import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { emptyStrengthExerciseLibrary, type StrengthExerciseLibrary } from "@shared/strength-exercise-library";
import { strengthLibraryQueryKey, useStrengthExerciseLibrary } from "./use-strength-exercise-library";

const fixture = vi.hoisted(() => ({ ownerId: "account-a", get: vi.fn(), change: vi.fn() }));
vi.mock("@/public-demo/use-viewer-session", () => ({ useViewerSession: () => ({ data: { user: { id: fixture.ownerId } } }) }));
vi.mock("@/api/strength-exercise-library", () => ({ getStrengthExerciseLibrary: fixture.get, changeStrengthExerciseLibrary: fixture.change }));
beforeEach(() => {
  fixture.ownerId = "account-a";
  fixture.get.mockReset().mockImplementation(async (ownerId: string) => ({ ...emptyStrengthExerciseLibrary(), usage: { [ownerId === "account-a" ? "squat" : "plank"]: 1 } }));
  fixture.change.mockReset();
});

it("keeps a late save response in its original account cache after an account switch", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(() => useStrengthExerciseLibrary(), { wrapper });
  await waitFor(() => expect(view.result.current.data?.usage.squat).toBe(1));
  let finish!: (value: StrengthExerciseLibrary) => void;
  fixture.change.mockImplementation(() => new Promise<StrengthExerciseLibrary>((resolve) => { finish = resolve; }));
  let saving!: Promise<StrengthExerciseLibrary>;
  act(() => { saving = view.result.current.change({ id: "save-a", kind: "REMOVE", exerciseId: "custom_example" }); });
  await waitFor(() => expect(fixture.change).toHaveBeenCalled());
  fixture.ownerId = "account-b"; view.rerender();
  await waitFor(() => expect(view.result.current.data?.usage.plank).toBe(1));
  await act(async () => { finish({ ...emptyStrengthExerciseLibrary(), usage: { deadlift: 7 } }); await saving; });
  expect(view.result.current.ownerId).toBe("account-b");
  expect(view.result.current.data?.usage).toEqual({ plank: 1 });
  expect(client.getQueryData(strengthLibraryQueryKey("account-a"))).toMatchObject({ usage: { deadlift: 7 } });
  expect(fixture.change.mock.calls[0][0]).toBe("account-a");
  view.unmount(); client.clear();
});
