import { equal, ok } from "node:assert/strict";
import { test } from "node:test";
import { colors } from "@brainarena/ui-tokens";
import {
  badgeChrome,
  buttonChrome,
  canActivate,
  cardChrome,
  dialogChrome,
  feedbackChrome,
  fieldChrome,
  playerDestinations,
  pressOffset,
  quirkUnavailablePoses,
  statusChrome,
  toggleChrome,
  validationMessage,
} from "./styles.ts";

test("primary game key uses orange with deep ink, and disabled removes the key", () => {
  const primary = buttonChrome("primary");
  equal(primary.backgroundColor, colors.secondary);
  equal(primary.color, colors.onSecondary);
  equal(primary.borderBottomWidth, 5);
  equal(primary.color === "#FFFFFF", false);
  const disabled = buttonChrome("primary", { disabled: true, pressed: true });
  equal(disabled.backgroundColor, colors.surfaceContainer);
  equal(disabled.opacity, 0.6);
  equal(disabled.borderBottomWidth, 0);
  equal(canActivate(true), false);
  equal(pressOffset(true, true, false), 0);
  equal(pressOffset(true, false, true), 0);
  equal(pressOffset(true, false, false), 2);
});

test("button variants keep approved foregrounds", () => {
  equal(buttonChrome("secondary").color, colors.onPrimary);
  equal(buttonChrome("danger").color, colors.onError);
  equal(buttonChrome("withIcon").backgroundColor, colors.tertiaryContainer);
  equal(buttonChrome("withIcon").color, colors.onTertiaryContainer);
  equal(buttonChrome("icon").minWidth, 44);
  equal(buttonChrome("tertiary").backgroundColor, colors.surfaceContainerLowest);
});

test("badges never put light text on lime, cyan, or orange", () => {
  equal(badgeChrome("numeric").color, colors.onLime);
  equal(badgeChrome("hint").color, colors.onTertiary);
  equal(badgeChrome("hint").backgroundColor, colors.tertiary);
  equal(badgeChrome("dot").backgroundColor, colors.secondary);
  equal(badgeChrome("success").color, colors.onSuccess);
  equal(badgeChrome("status").backgroundColor, colors.primaryContainer);
});

test("fields, toggles, dialogs, cards, and status expose their interaction chrome", () => {
  const invalid = fieldChrome(true, true);
  equal(invalid.borderColor, colors.error);
  equal(invalid.backgroundColor, colors.secondaryContainer);
  equal(fieldChrome(false, false).borderWidth, 1);
  equal(
    validationMessage(false, "Please type DELETE exactly to confirm."),
    "Please type DELETE exactly to confirm.",
  );
  equal(validationMessage(true, "Please type DELETE exactly to confirm."), undefined);
  equal(toggleChrome(true).trackColor, colors.electricViolet);
  equal(toggleChrome(false).trackColor, colors.surfaceContainerHigh);
  equal(toggleChrome(true).knobTravel, 20);
  equal(dialogChrome("destructive").confirmBackground, colors.error);
  equal(dialogChrome("destructive").confirmColor, colors.onError);
  equal(dialogChrome("confirm").confirmBackground, colors.primary);
  equal(cardChrome("selected").borderColor, colors.electricViolet);
  equal(cardChrome("action").backgroundColor, colors.deepInk);
  equal(cardChrome("action").color, colors.onDeepInk);
  equal(feedbackChrome("error").titleColor, colors.error);
  equal(feedbackChrome("success").borderColor, colors.success);
  equal(statusChrome("healthy").color, colors.onSuccess);
  equal(statusChrome("pending").backgroundColor, colors.secondaryContainer);
  equal(statusChrome("failed").color, colors.onError);
  equal(statusChrome("closed").backgroundColor, colors.surfaceContainer);
});

test("player navigation stays on the four player destinations", () => {
  equal(playerDestinations.map((item) => item.label).join(","), "Home,Explore,Ranks,Profile");
  ok(quirkUnavailablePoses.includes("celebrating"));
  ok(quirkUnavailablePoses.includes("cheering"));
});
