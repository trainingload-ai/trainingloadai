import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const imagePropsLog = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    imagePropsLog.push(props);
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={String(props.src)}
        alt={String(props.alt ?? "")}
        width={Number(props.width)}
        height={Number(props.height)}
        className={String(props.className ?? "")}
        data-priority={props.priority ? "true" : "false"}
      />
    );
  },
}));

import ThemeLogo from "./ThemeLogo";

afterEach(() => {
  cleanup();
  imagePropsLog.length = 0;
});

describe("ThemeLogo", () => {
  it("keeps dark:hidden / hidden dark:block swap without preloading both SVGs via priority", () => {
    render(<ThemeLogo width={120} height={24} alt="Trainingload.ai" />);

    const images = screen.getAllByAltText("Trainingload.ai");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", "/LOGO_DARK.svg");
    expect(images[0]).toHaveClass("dark:hidden");
    expect(images[0]).toHaveAttribute("data-priority", "false");

    expect(images[1]).toHaveAttribute("src", "/LOGO_LIGHT.svg");
    expect(images[1]).toHaveClass("hidden", "dark:block");
    expect(images[1]).toHaveAttribute("data-priority", "false");

    expect(imagePropsLog.every((props) => props.priority === undefined)).toBe(
      true,
    );
  });
});
