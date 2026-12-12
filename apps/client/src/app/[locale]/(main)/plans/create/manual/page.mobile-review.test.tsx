import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ManualPlanCreateRedirectPage from "./page";

const replaceMock = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

describe("ManualPlanCreateRedirectPage", () => {
  beforeEach(() => {
    replaceMock.mockReset();
  });

  it("redirects legacy manual plan creation route to the calendar workspace", async () => {
    const { container } = render(<ManualPlanCreateRedirectPage />);

    expect(container).toBeEmptyDOMElement();
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/calendar");
    });
  });
});
