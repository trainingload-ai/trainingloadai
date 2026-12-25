import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

type UPlotModule = {
  fmtNum: (val: number) => string;
  tzDate: (date: Date, tz: string) => Date;
};

type FormatKind = "esm" | "cjs";

const requireFromHere = createRequire(import.meta.url);
const uplotDir = path.dirname(requireFromHere.resolve("uplot/package.json"));
const esmPath = path.join(uplotDir, "dist/uPlot.esm.js");
const cjsPath = path.join(uplotDir, "dist/uPlot.cjs.js");

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "window",
);
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);
const originalLanguageDescriptor = Object.getOwnPropertyDescriptor(
  globalThis.navigator,
  "language",
);
const originalNumberFormat = Intl.NumberFormat;
const originalDateTimeFormat = Intl.DateTimeFormat;

let importCounter = 0;

function restoreGlobals() {
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, "window", originalWindowDescriptor);
  }
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  }
  if (originalLanguageDescriptor) {
    Object.defineProperty(
      globalThis.navigator,
      "language",
      originalLanguageDescriptor,
    );
  } else {
    delete (globalThis.navigator as { language?: unknown }).language;
  }
  Intl.NumberFormat = originalNumberFormat;
  Intl.DateTimeFormat = originalDateTimeFormat;
}

function setNavigatorLanguage(value: string | undefined) {
  Object.defineProperty(globalThis.navigator, "language", {
    configurable: true,
    enumerable: true,
    get: () => value,
  });
}

async function loadFreshUPlot(format: FormatKind): Promise<UPlotModule> {
  if (format === "cjs") {
    delete requireFromHere.cache[cjsPath];
    const mod = requireFromHere(cjsPath) as UPlotModule & {
      default?: UPlotModule;
    };
    return mod.default ?? mod;
  }

  importCounter += 1;
  const specifier = `${pathToFileURL(esmPath).href}?case=${importCounter}`;
  const mod = (await import(/* @vite-ignore */ specifier)) as {
    default: UPlotModule;
  };
  return mod.default;
}

describe.each<FormatKind>(["esm", "cjs"])(
  "uplot@1.6.32 POSIX locale safety (%s)",
  (format) => {
    afterEach(() => {
      restoreGlobals();
    });

    it.each<{
      label: string;
      language: string | undefined;
      expected: string;
    }>([
      {
        label: "en-US@posix (iOS 16.1 Safari POSIX tag)",
        language: "en-US@posix",
        expected: "1,234,567.89",
      },
      {
        label: "zh-CN@posix",
        language: "zh-CN@posix",
        expected: "1,234,567.89",
      },
      {
        label: "de-DE@posix (preserves regional decimal/grouping separators)",
        language: "de-DE@posix",
        expected: "1.234.567,89",
      },
      {
        label: "C (POSIX C locale)",
        language: "C",
        expected: "1,234,567.89",
      },
      {
        label: "empty string",
        language: "",
        expected: "1,234,567.89",
      },
      {
        label: "undefined navigator.language",
        language: undefined,
        expected: "1,234,567.89",
      },
      {
        label: "standard en-US",
        language: "en-US",
        expected: "1,234,567.89",
      },
    ])(
      "loads without RangeError for browser navigator.language = $label",
      async ({ language, expected }) => {
        setNavigatorLanguage(language);

        const uPlot = await loadFreshUPlot(format);

        expect(uPlot.fmtNum(1234567.89)).toBe(expected);
      },
    );

    it("falls back to en-US when Intl.NumberFormat(undefined) throws RangeError", async () => {
      setNavigatorLanguage("C");

      const MockNumberFormat = function (
        locales?: Intl.LocalesArgument,
        options?: Intl.NumberFormatOptions,
      ) {
        if (locales === undefined) {
          throw new RangeError("Invalid default locale");
        }
        return new originalNumberFormat(locales, options);
      } as unknown as typeof Intl.NumberFormat;
      MockNumberFormat.supportedLocalesOf =
        originalNumberFormat.supportedLocalesOf;
      Intl.NumberFormat = MockNumberFormat;

      const uPlot = await loadFreshUPlot(format);

      expect(uPlot.fmtNum(1234567.89)).toBe("1,234,567.89");
    });

    it("falls back to String(val) when Intl.NumberFormat always throws", async () => {
      setNavigatorLanguage("en-US@posix");

      const AlwaysThrowNumberFormat = function () {
        throw new RangeError("Intl.NumberFormat unavailable");
      } as unknown as typeof Intl.NumberFormat;
      AlwaysThrowNumberFormat.supportedLocalesOf =
        originalNumberFormat.supportedLocalesOf;
      Intl.NumberFormat = AlwaysThrowNumberFormat;

      const uPlot = await loadFreshUPlot(format);

      expect(uPlot.fmtNum(1234567.89)).toBe("1234567.89");
    });

    it("uses deterministic en-US formatting during SSR when window is undefined", async () => {
      setNavigatorLanguage("de-DE");
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: undefined,
      });

      const uPlot = await loadFreshUPlot(format);

      expect(uPlot.fmtNum(1234567.89)).toBe("1,234,567.89");
    });

    it("falls back to UTC when Intl.DateTimeFormat throws at module evaluation", async () => {
      setNavigatorLanguage("en-US@posix");

      const ThrowingDateTimeFormat = function () {
        throw new RangeError("Invalid timezone locale");
      } as unknown as typeof Intl.DateTimeFormat;
      ThrowingDateTimeFormat.supportedLocalesOf =
        originalDateTimeFormat.supportedLocalesOf;
      Intl.DateTimeFormat = ThrowingDateTimeFormat;

      const uPlot = await loadFreshUPlot(format);

      expect(uPlot.fmtNum(1234567.89)).toBe("1,234,567.89");
      const sample = new Date("2026-12-25T12:00:00.000Z");
      expect(uPlot.tzDate(sample, "UTC").getTime()).toBe(
        sample.getTime() + sample.getTimezoneOffset() * 6e4,
      );
    });
  },
);
