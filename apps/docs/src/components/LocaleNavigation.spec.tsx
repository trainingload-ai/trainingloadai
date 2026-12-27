// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { i18n } from "@/lib/i18n";
import { CustomHeader } from "./CustomHeader";
import { DocsHeader } from "./DocsHeader";
import { LocalePreferenceSync } from "./LocalePreferenceSync";
import { LocaleSuggestion } from "./LocaleSuggestion";
import { SiteErrorState } from "./site-error-state";

const push = vi.fn();
let routeLang = "en";
vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: routeLang }),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
  useRouter: () => ({ push }),
}));
vi.mock("fumadocs-ui/contexts/sidebar", () => ({
  useSidebar: () => ({ open: false, setOpen: vi.fn() }),
}));

let root: Root;
beforeEach(() => {
  routeLang = "en";
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["zh-CN"]);
  localStorage.setItem("preferred-locale", "ja");
  document.cookie = "NEXT_LOCALE=ja; Path=/";
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  localStorage.clear();
  document.cookie = "NEXT_LOCALE=; Max-Age=0; Path=/";
  push.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function visit(path: string) {
  history.replaceState(null, "", path + "?q=1#faq");
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <LocalePreferenceSync />
        <LocaleSuggestion />
        <CustomHeader />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
}

const desktop = 'button[aria-label="Language: EN"]';
const mobile = 'button[aria-controls="mobile-language-options"]';
const button = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector);
const click = async (selector: string) =>
  act(async () => button(selector)!.click());

it.each(i18n.languages)(
  "links the docs logo to the %s homepage and keeps separate docs links",
  async (lang) => {
    routeLang = lang;
    const prefix = lang === "en" ? "" : `/${lang}`;
    const docs = `${prefix}/docs`;
    history.replaceState(null, "", `${docs}/metrics`);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale={lang} messages={en} timeZone="UTC">
          <DocsHeader />
        </NextIntlClientProvider>,
      );
    });

    const logo = document
      .querySelector('nav img[alt="Trainingload.ai"]')
      ?.closest("a");
    expect(logo?.getAttribute("href")).toBe(prefix || "/");
    expect(document.querySelectorAll(`nav a[href="${docs}"]`)).toHaveLength(2);
    await click('[aria-controls="docs-mobile-menu"]');
    expect(
      document.querySelector(`#docs-mobile-menu a[href="${docs}"]`),
    ).not.toBeNull();
    expect(document.querySelector("a a")).toBeNull();
  },
);

it.each([
  "/running-times/3k",
  "/running-times/3-mile",
  "/cooper-test-calculator",
  "/swimming-calorie-calculator",
  "/stationary-bike-calorie-calculator",
  "/rowing-calorie-calculator",
  "/hiking-calorie-calculator",
  "/track-split-calculator",
  "/carb-loading-calculator",
  "/race-weight-calculator",
  "/sweat-rate-calculator",
  "/pace-band-generator",
  "/grade-adjusted-pace-calculator",
])(
  "keeps %s in English without changing the visitor's language preference",
  async (path) => {
    await visit(path);
    await click('[aria-controls="site-mobile-menu"]');
    expect.soft(button(desktop)).toBeNull();
    expect.soft(button(mobile)).toBeNull();
    expect.soft(document.querySelector("aside [role=status]")).toBeNull();
    expect.soft(localStorage.getItem("preferred-locale")).toBe("ja");
    expect.soft(document.cookie).toContain("NEXT_LOCALE=ja");
    expect(push).not.toHaveBeenCalled();
  },
);

it("restores the menu and browser suggestion on an available non-indexed translation", async () => {
  await visit("/running-times/3k");
  await visit("/combine-fit-files");
  expect(button(desktop)).not.toBeNull();
  await click('[aria-controls="site-mobile-menu"]');
  await click(mobile);
  expect(
    document.querySelector(
      '#mobile-language-options a[href="/zh/combine-fit-files?q=1"]',
    ),
  ).not.toBeNull();
  await click("aside button");
  expect(push).toHaveBeenCalledWith("/zh/combine-fit-files?q=1#faq", {
    scroll: false,
  });
  expect(localStorage.getItem("preferred-locale")).toBe("zh");
});

it.each(["/running-times/3k", "/grade-adjusted-pace-calculator"])(
  "ignores stale locale controls after navigating to %s before the next render",
  async (path) => {
    await visit("/running-pace-calculator");
    await click('[aria-controls="site-mobile-menu"]');
    await click(mobile);
    const link = document.querySelector<HTMLAnchorElement>(
      '#mobile-language-options a[href="/zh/running-pace-calculator?q=1"]',
    )!;
    history.pushState(null, "", path + "?q=1#faq");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => {
      link.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    await click("aside button");
    expect(push).not.toHaveBeenCalled();
    expect(localStorage.getItem("preferred-locale")).toBe("en");
    expect(document.cookie).toContain("NEXT_LOCALE=en");
  },
);

it.each(["plan", "pricing", "converter"])(
  "ignores polluted optimistic route param lang=%s in CustomHeader, DocsHeader, and SiteErrorState",
  async (pollutedLang) => {
    routeLang = pollutedLang;
    history.replaceState(null, "", `/${pollutedLang}`);

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <CustomHeader
            newUserGift={{ accessDays: 30, bonusCredits: 1000 }}
          />
        </NextIntlClientProvider>,
      );
    });

    expect(document.querySelector('nav a[href="/plan"]')).not.toBeNull();
    expect(document.querySelector('nav a[href="/docs"]')).not.toBeNull();
    expect(
      document.querySelector(`a[href="/${pollutedLang}/plan"]`),
    ).toBeNull();
    expect(
      document.querySelector(`a[href="/${pollutedLang}/docs"]`),
    ).toBeNull();
    expect(
      document.querySelector('a[href="https://app.trainingload.ai/en"]'),
    ).not.toBeNull();
    expect(
      document.querySelector(
        `a[href="https://app.trainingload.ai/${pollutedLang}"]`,
      ),
    ).toBeNull();
    expect(document.body.textContent).toContain("1,000");

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <DocsHeader />
        </NextIntlClientProvider>,
      );
    });

    const docsLogo = document
      .querySelector('nav img[alt="Trainingload.ai"]')
      ?.closest("a");
    expect(docsLogo?.getAttribute("href")).toBe("/");
    expect(document.querySelectorAll('nav a[href="/docs"]')).toHaveLength(2);
    expect(
      document.querySelector(`a[href="/${pollutedLang}/"]`),
    ).toBeNull();
    expect(
      document.querySelector(`a[href="/${pollutedLang}/docs"]`),
    ).toBeNull();
    expect(
      document.querySelector('a[href="https://app.trainingload.ai/en"]'),
    ).not.toBeNull();
    expect(
      document.querySelector(
        `a[href="https://app.trainingload.ai/${pollutedLang}"]`,
      ),
    ).toBeNull();

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <SiteErrorState kind="server-error" />
        </NextIntlClientProvider>,
      );
    });

    expect(document.querySelector('a[href="/"]')).not.toBeNull();
    expect(document.querySelector(`a[href="/${pollutedLang}/"]`)).toBeNull();

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <SiteErrorState kind="not-found" />
        </NextIntlClientProvider>,
      );
    });

    expect(document.querySelector('a[href="/"]')).not.toBeNull();
    expect(document.querySelector('a[href="/docs"]')).not.toBeNull();
    expect(document.querySelector(`a[href="/${pollutedLang}/"]`)).toBeNull();
    expect(
      document.querySelector(`a[href="/${pollutedLang}/docs"]`),
    ).toBeNull();
  },
);
