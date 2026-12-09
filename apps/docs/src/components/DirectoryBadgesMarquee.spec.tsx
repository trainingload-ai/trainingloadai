import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let mockPathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

vi.mock("next/image", () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      unoptimized?: boolean;
    },
  ) => {
    const imgProps = { ...props };
    delete imgProps.unoptimized;
    return createElement("img", imgProps);
  },
}));

import { DirectoryBadgesMarquee } from "./DirectoryBadgesMarquee";

describe("DirectoryBadgesMarquee", () => {
  it("adds nofollow to every external badge link and avoids duplicate anchor clones", () => {
    mockPathname = "/";
    const html = renderToStaticMarkup(<DirectoryBadgesMarquee />);

    const anchors = [...html.matchAll(/<a\b[^>]*>/g)].map((match) => match[0]);
    expect(anchors).toHaveLength(7);

    const hrefs = anchors.map((tag) => tag.match(/href="([^"]+)"/)?.[1]);
    expect(new Set(hrefs).size).toBe(7);

    for (const tag of anchors) {
      expect(tag).toContain('target="_blank"');
      expect(tag).toContain('rel="noopener noreferrer nofollow"');
    }

    const hiddenCloneMatch = html.match(
      /<div[^>]*aria-hidden="true"[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>\s*<\/div>$/,
    );
    expect(hiddenCloneMatch).not.toBeNull();
    expect(hiddenCloneMatch?.[1]).not.toContain("<a ");
    expect(hiddenCloneMatch?.[1]).toContain('alt=""');
  });

  it("renders nothing outside homepage routes", () => {
    mockPathname = "/converter";
    expect(renderToStaticMarkup(<DirectoryBadgesMarquee />)).toBe("");
  });
});
