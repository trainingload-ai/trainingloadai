import assert from "node:assert/strict";
import test from "node:test";

import {
  chartColors,
  chartColorsByScheme,
  colors,
  motion,
  progressColorsByScheme,
  radii,
  semanticSpacing,
  shadows,
  typeScale,
  typography,
} from "../src/tokens.mjs";
import { withAlpha } from "../src/color-utils.mjs";

function luminance(hex) {
  const channels = [1, 3, 5]
    .map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort(
    (left, right) => right - left,
  );
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("normal text color pairs satisfy WCAG AA", () => {
  assert.ok(contrast(colors.light.foreground, colors.light.background) >= 4.5);
  assert.ok(
    contrast(colors.light.mutedForeground, colors.light.background) >= 4.5,
  );
  assert.ok(contrast(colors.dark.foreground, colors.dark.background) >= 4.5);
  assert.ok(
    contrast(colors.dark.mutedForeground, colors.dark.background) >= 4.5,
  );
  assert.ok(contrast(colors.light.brandForeground, colors.light.brand) >= 4.5);
  assert.ok(contrast(colors.dark.brandForeground, colors.dark.brand) >= 4.5);
});

test("secondary text and load values stay readable on product surfaces", () => {
  for (const scheme of Object.values(colors)) {
    for (const surface of [
      scheme.background,
      scheme.card,
      scheme.muted,
      scheme.secondary,
      scheme.surface,
      scheme.surfaceStrong,
    ]) {
      assert.ok(contrast(scheme.mutedForeground, surface) >= 4.5);
      assert.ok(contrast(scheme.load, surface) >= 4.5);
    }
    assert.ok(contrast(scheme.card, scheme.muted) >= 1.15);
  }
});

test("content surfaces preserve Client's rendered hierarchy", () => {
  assert.equal(colors.light.surface, "#F2F2F4");
  assert.equal(colors.light.surfaceStrong, colors.light.surface);
  assert.notEqual(colors.light.surface, colors.light.card);
  assert.equal(colors.dark.surfaceStrong, "#27272E");
  assert.ok(
    luminance(colors.dark.background) < luminance(colors.dark.surface) &&
      luminance(colors.dark.surface) < luminance(colors.dark.card) &&
      luminance(colors.dark.card) < luminance(colors.dark.popover),
  );
  assert.ok(contrast(colors.dark.surface, colors.dark.background) >= 1.1);
  assert.ok(contrast(colors.dark.card, colors.dark.surface) >= 1.1);
  assert.ok(contrast(colors.dark.popover, colors.dark.card) >= 1.15);
  assert.ok(contrast(colors.dark.mutedForeground, colors.dark.popover) >= 4.5);
  for (const [mode, scheme] of Object.entries(colors)) {
    assert.ok(contrast(scheme.foreground, scheme.surface) >= 4.5);
    assert.ok(contrast(scheme.foreground, scheme.surfaceStrong) >= 4.5);
    assert.ok(contrast(scheme.card, scheme.background) >= 1.04);
    assert.ok(contrast(scheme.surface, scheme.background) >= 1.05);
    assert.ok(contrast(scheme.muted, scheme.background) >= 1.12);
    assert.equal(scheme.border, "#00000000");
    assert.equal(scheme.sidebarBorder, "#00000000");
    assert.equal(withAlpha(scheme.border, 0.5), "rgba(0,0,0,0)");
    assert.ok(scheme.divider && scheme.divider !== "#00000000");
    assert.notEqual(withAlpha(scheme.divider, 1), "rgba(0,0,0,0)");
    assert.ok(scheme.chartGrid && scheme.chartGrid !== "#00000000");
    assert.ok(contrast(scheme.navActiveForeground, scheme.navActive) >= 4.5);
    assert.ok(shadows[mode].card.length > 0);
    assert.ok(shadows[mode].popover.length > 0);
    for (const semantic of [
      scheme.success,
      scheme.warning,
      scheme.info,
      scheme.destructive,
      scheme.load,
    ]) {
      assert.ok(contrast(semantic, scheme.background) >= 4.5);
      assert.ok(contrast(semantic, scheme.surface) >= 4.5);
      assert.ok(contrast(semantic, scheme.card) >= 4.5);
    }
  }
  assert.ok(contrast(colors.dark.popover, colors.dark.card) >= 1.15);
});

test("Plan A typography scale and 4px semantic spacing stay strict", () => {
  assert.match(typography.webSans, /Inter/);
  assert.match(typography.webDisplay, /Inter/);
  for (const [role, entry] of Object.entries(typeScale)) {
    assert.ok(entry.fontSize >= 12, `${role}: minimum font size is 12px`);
    assert.ok(entry.lineHeight >= entry.fontSize);
  }
  for (const [name, px] of Object.entries(semanticSpacing)) {
    assert.equal(px % 4, 0, `${name}: semantic spacing must follow the 4px grid`);
  }
});

test("product radii stay compact while overlays remain distinct", () => {
  assert.ok(radii.compact < radii.control);
  assert.ok(radii.control <= 8);
  assert.ok(radii.control < radii.surface);
  assert.ok(radii.surface < radii.overlay);
  assert.ok(radii.overlay < radii.feature);
  assert.ok(radii.feature <= 20);
});

test("training chart colors remain separate from the brand token", () => {
  assert.notEqual(chartColors.actual, colors.light.brand);
  assert.notEqual(chartColors.planned, colors.light.brand);
  assert.notEqual(chartColors.fatigue, colors.light.brand);
  assert.notEqual(chartColors.form, colors.light.brand);
  for (const mode of ["light", "dark"]) {
    for (const value of Object.values(chartColorsByScheme[mode])) {
      assert.ok(contrast(value, colors[mode].background) >= 3.0);
      assert.ok(contrast(value, colors[mode].surface) >= 3.0);
    }
  }
});

test("progress bar tokens stay bright and airy with readable overlay text", () => {
  for (const [role, pair] of Object.entries(progressColorsByScheme.light)) {
    // Light tracks stay soft (100-level) and fills stay brighter than dark chart strokes.
    assert.ok(luminance(pair.track) > 0.75, `light.${role}.track should stay soft and airy`);
    assert.ok(luminance(pair.fill) > 0.2, `light.${role}.fill should stay mid-bright`);
    assert.ok(
      contrast(colors.light.foreground, pair.track) >= 4.5,
      `light.${role}.track must keep foreground readable`,
    );
    assert.ok(
      contrast(colors.light.foreground, pair.fill) >= 4.5,
      `light.${role}.fill must keep foreground readable`,
    );
  }
  for (const [role, pair] of Object.entries(progressColorsByScheme.dark)) {
    assert.ok(luminance(pair.track) < 0.08, `dark.${role}.track should stay subtle on dark cards`);
    assert.ok(luminance(pair.fill) > 0.25, `dark.${role}.fill should stay luminous on dark cards`);
    assert.ok(
      contrast(colors.dark.foreground, pair.track) >= 4.5,
      `dark.${role}.track must keep light foreground readable`,
    );
    assert.ok(
      contrast(colors.dark.primaryForeground, pair.fill) >= 4.5,
      `dark.${role}.fill must keep dark overlay text readable`,
    );
  }
});

test("motion tokens use practical interface durations", () => {
  assert.ok(motion.fast >= 80 && motion.fast <= 160);
  assert.ok(motion.standard >= motion.fast && motion.standard <= 240);
  assert.ok(motion.page <= 300);
});
