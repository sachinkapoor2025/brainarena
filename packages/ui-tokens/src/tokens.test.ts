import assert from "node:assert/strict";
import test from "node:test";
import { brightSurfaces, colors, foregroundOnBright, lightText } from "./colors.js";
import { contrastRatio } from "./contrast.js";
import { layout, listLayoutForWidth, navigationPattern, radius, spacing } from "./layout.js";
import { motion, motionDuration } from "./motion.js";
import { fontFamily, resolveTypeRole, typeScale } from "./typography.js";

const bodyTextContrast = 4.5;

test("bright surfaces keep deep ink and reject light text", () => {
  for (const surface of Object.values(brightSurfaces)) {
    assert.ok(contrastRatio(lightText, surface) < bodyTextContrast);
  }
  assert.equal(foregroundOnBright.lime, colors.onLime);
  assert.equal(foregroundOnBright.cyan, colors.onTertiary);
  assert.equal(foregroundOnBright.orange, colors.onSecondary);
  assert.equal(colors.onLime, "#211B38");
  assert.ok(contrastRatio(foregroundOnBright.lime, brightSurfaces.lime) >= bodyTextContrast);
  assert.ok(contrastRatio(foregroundOnBright.cyan, brightSurfaces.cyan) >= bodyTextContrast);
  assert.ok(contrastRatio(foregroundOnBright.orange, brightSurfaces.orange) >= bodyTextContrast);
});

test("designed ink and inverse pairs stay readable", () => {
  const pairs = [
    [colors.onSurface, colors.surface],
    [colors.onPrimary, colors.primary],
    [colors.onSuccess, colors.success],
    [colors.onError, colors.error],
    [colors.onElectricViolet, colors.electricViolet],
    [colors.onDeepInk, colors.deepInk],
    [colors.onPrimaryContainer, colors.primaryContainer],
  ] as const;
  for (const [foreground, background] of pairs) {
    assert.ok(
      contrastRatio(foreground, background) >= bodyTextContrast,
      `${foreground} on ${background}`,
    );
  }
});

test("type scale uses the design families, sizes, and mobile fallbacks", () => {
  assert.equal(typeScale.displayLg.fontFamily, fontFamily.display);
  assert.equal(typeScale.displayLg.fontSize, 64);
  assert.equal(typeScale.displayLg.lineHeight, 68);
  assert.equal(typeScale.displayLg.letterSpacing, -1.28);
  assert.equal(typeScale.bodyMd.fontFamily, fontFamily.body);
  assert.equal(typeScale.labelSm.fontFamily, fontFamily.bodyBold);
  assert.equal(typeScale.labelMd.letterSpacing, 0.72);
  assert.equal(typeScale.labelSm.textTransform, "none");
  assert.equal(typeScale.monoSm.fontFamily, fontFamily.mono);
  assert.equal(typeScale.monoSm.tabularFigures, true);
  assert.equal(resolveTypeRole("displayLg", layout.phoneReference, true), "displayLgMobile");
  assert.equal(resolveTypeRole("headlineLg", layout.tabletReference, true), "headlineLg");
  assert.equal(resolveTypeRole("displayLg", layout.phoneReference, false), "displayLg");
});

test("spacing, radii, and motion match the design system", () => {
  assert.deepEqual(Object.values(spacing), [4, 8, 12, 16, 20, 24, 32, 48]);
  assert.deepEqual(Object.values(radius), [8, 12, 16, 20, 28, 9999]);
  assert.equal(motion.press.duration, 120);
  assert.equal(motion.pop.duration, 280);
  assert.equal(motion.float.duration, 4000);
  assert.equal(motionDuration(motion.float.duration, true), 0);
  assert.equal(motionDuration(motion.press.duration, false), 120);
});

test("viewport helpers follow the approved breakpoints", () => {
  assert.equal(navigationPattern(layout.phoneReference), "bottom");
  assert.equal(navigationPattern(layout.tabletMin), "rail");
  assert.equal(navigationPattern(layout.tabletReference), "rail");
  assert.equal(navigationPattern(layout.desktopMin), "sidebar");
  assert.equal(navigationPattern(layout.desktopReference), "sidebar");
  assert.equal(listLayoutForWidth(layout.phoneReference), "cards");
  assert.equal(listLayoutForWidth(layout.tabletMin - 1), "cards");
  assert.equal(listLayoutForWidth(layout.tabletMin), "table");
  assert.equal(layout.phoneMargin, 20);
  assert.equal(layout.touchTarget, 44);
});
