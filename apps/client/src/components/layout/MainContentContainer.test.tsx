import { act, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { expect, it, vi } from "vitest";
import { MainContentContainer } from "./MainContentContainer";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

it("keeps the shell mounted while a streamed route is pending", async () => {
  const route = Promise.withResolvers<React.ReactElement>();

  await act(async () => {
    render(
      <Suspense fallback="Loading shell">
        <main>
          <MainContentContainer>{route.promise}</MainContentContainer>
        </main>
      </Suspense>,
    );
  });

  const shell = screen.getByRole("main");
  expect(screen.getByRole("status")).toHaveTextContent("loadingEllipsis");
  await act(async () => {
    route.resolve(<article>Overview</article>);
    await route.promise;
  });
  expect(screen.getByRole("main")).toBe(shell);
  expect(screen.getByRole("article")).toHaveTextContent("Overview");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
