import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import AiCoachLoading from "./loading";

it("groups neutral messages together and reserves a separate bottom composer", () => {
  const { container } = render(<AiCoachLoading />);
  const mobile = container.querySelector(".pc\\:hidden");
  expect(mobile?.querySelector(".bg-warning-soft, .justify-between")).toBeNull();
  expect(mobile?.firstElementChild).toHaveClass("flex-1", "gap-5");
  expect(mobile?.lastElementChild).toHaveClass("shrink-0", "pb-safe-or-1");
  expect(container.firstElementChild).toHaveAttribute("aria-busy", "true");
});
