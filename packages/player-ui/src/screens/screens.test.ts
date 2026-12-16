import { equal } from "node:assert/strict";
import { test } from "node:test";
import { layout } from "@brainarena/ui-tokens";
import { resolvePlayerRoute, shellChrome } from "../navigation/routes.ts";
import {
  deriveAgeCategory,
  guestPreviewDestination,
  guestMergeSentence,
  profileAgeCategory,
  validateConnectedProfile,
  registerResult,
  signInResult,
  transferConfirmResult,
  validateRegistration,
  validateSignIn,
} from "./entry-validation.ts";
import {
  isImplementedPlayerScreen,
  phoneEntryTab,
  playerJourney,
  resolveEnterPanel,
  zonePath,
} from "./journey.ts";
import { homePreview, transferPreview } from "./preview-content.ts";
import { guestGreeting, loadAuthenticatedDisplayName, playerGreeting } from "./player-greeting.ts";
import type { PlayerAuthClient } from "../auth/player-auth-client.ts";
import {
  entryArrangement,
  homeArrangement,
  transferArrangement,
  welcomeArrangement,
  zoneArrangement,
} from "./screen-layout.ts";
import { zoneCatalogue, zonesForHome } from "./zone-catalogue.ts";

const today = new Date("2026-12-11T00:00:00Z");

test("welcome, sign-in, registration, and guest preview stay unauthenticated", () => {
  equal(playerJourney.guestEntry, "/enter");
  equal(playerJourney.signIn, "/enter?panel=sign-in");
  equal(playerJourney.registration, "/enter?panel=register");
  equal(resolveEnterPanel("sign-in"), "sign-in");
  equal(phoneEntryTab("sign-in"), "entry");
  equal(phoneEntryTab("register"), "register");
  const guest = guestPreviewDestination();
  equal(guest.path, "/home?preview=guest");
  equal(guest.sessionIssued, false);
  equal(resolvePlayerRoute(guest.path, "web").id, "home");
  equal(resolvePlayerRoute(guest.path, "web").preview, "guest");
  equal(signInResult(validateSignIn({ email: "", password: "" })).kind, "invalid");
  equal(
    signInResult(validateSignIn({ email: "ada@brainarena.dev", password: "secret" })).kind,
    "preview",
  );
  const registration = validateRegistration(
    {
      email: "ada@brainarena.dev",
      password: "short",
      birthYear: "2000",
      country: "India",
      termsAccepted: true,
    },
    today,
  );
  equal(registerResult(registration).kind, "invalid");
  equal(
    registerResult(
      validateRegistration(
        {
          email: "ada@brainarena.dev",
          password: "long-enough-password",
          birthYear: "2000",
          country: "India",
          termsAccepted: false,
        },
        today,
      ),
    ).kind,
    "invalid",
  );
  const accepted = registerResult(
    validateRegistration(
      {
        email: "ada@brainarena.dev",
        password: "long-enough-password",
        birthYear: "2000",
        country: "India",
        termsAccepted: true,
      },
      today,
    ),
  );
  equal(accepted.kind, "preview");
  if (accepted.kind === "preview") {
    equal(accepted.path, "/enter?panel=verify");
  }
});

test("age category is derived for display and is not a stored date of birth", () => {
  equal(deriveAgeCategory(2000, today), "18+");
  equal(deriveAgeCategory(2010, today), "15–17");
  equal(deriveAgeCategory(2012, today), null);
  equal(profileAgeCategory("2000", today), "18+");
  equal(profileAgeCategory("2010", today), "15-17");
  equal(profileAgeCategory("2012", today), null);
  const connected = validateConnectedProfile(
    { displayName: "Ada", birthYear: "2010", country: "India" },
    today,
  );
  equal(
    connected.some((issue) => issue.field === "country"),
    true,
  );
  equal(
    validateConnectedProfile({ displayName: "Ada", birthYear: "2010", country: "IN" }, today)
      .length,
    0,
  );
  equal(guestMergeSentence({ pointsApplied: 25, points: 25 }), "Guest progress was transferred.");
  equal(
    guestMergeSentence({ pointsApplied: 0, points: 0 }),
    "Guest progress was transferred. The guest session had no points to add.",
  );
  equal(
    guestMergeSentence({ pointsApplied: 0, points: 25 }),
    "Guest progress was already transferred. No points were added.",
  );
  equal(
    guestMergeSentence({
      pointsApplied: 0,
      points: 0,
      session: { merge: { status: "already_transferred" } },
    }),
    "Guest progress was already transferred. No points were added.",
  );
});

test("transfer confirmation does not merge progress", () => {
  const result = transferConfirmResult();
  equal(result.transferred, false);
  equal(result.duplicatesCreated, false);
  equal(transferPreview.kind, "development-preview");
  equal(homePreview.kind, "development-preview");
  equal(result.notice.includes("not transferred"), true);
});

test("zone cards navigate to catalogue routes without opening gameplay", () => {
  equal(zoneCatalogue.length, 5);
  equal(
    zonesForHome("phone")
      .map((zone) => zone.slug)
      .join(","),
    "mystery,funny,idea-lab,puzzle,what-if",
  );
  equal(
    zonesForHome("desktop")
      .map((zone) => zone.slug)
      .join(","),
    "mystery,funny,idea-lab,puzzle,what-if",
  );
  for (const zone of zoneCatalogue) {
    const route = resolvePlayerRoute(zonePath(zone.slug), "web");
    equal(route.id, "zone");
    equal(route.params.zone, zone.slug);
  }
  equal(playerJourney.dailyCase.startsWith("/challenges/"), true);
  equal(homePreview.dailyAssigned, false);
  equal(homePreview.seasonActive, false);
  equal(homePreview.dailyBody.includes("No daily challenge"), true);
  equal(playerJourney.privacy, "/settings/privacy");
  equal(playerJourney.deletion, "/account/deletion");
  equal(isImplementedPlayerScreen("zones"), true);
  equal(isImplementedPlayerScreen("zone"), true);
  equal(isImplementedPlayerScreen("challenge"), true);
  equal(isImplementedPlayerScreen("leaderboards"), true);
  equal(isImplementedPlayerScreen("profile"), true);
  equal(isImplementedPlayerScreen("deletion"), true);
});

test("an unauthenticated visitor is greeted as a guest", async () => {
  equal(playerGreeting(null), guestGreeting);
  equal(playerGreeting("   "), guestGreeting);
  equal(guestGreeting, "Welcome, Guest!");
  equal(await loadAuthenticatedDisplayName(undefined), null);
  const missing = {
    accessToken: () => null,
    readProfile: async () => {
      throw new Error("profile must not load without a token");
    },
  } as unknown as PlayerAuthClient;
  equal(await loadAuthenticatedDisplayName(missing), null);
});

test("an authenticated profile name is shown and a failed profile load stays a guest", async () => {
  equal(playerGreeting("Ada"), "Welcome back, Ada!");
  const expired = {
    accessToken: () => "expired-token",
    readProfile: async () => ({
      ok: false,
      status: 401,
      code: "unauthorized",
      message: "The session is expired.",
    }),
  } as unknown as PlayerAuthClient;
  equal(await loadAuthenticatedDisplayName(expired), null);
  equal(playerGreeting(await loadAuthenticatedDisplayName(expired)), guestGreeting);
  const signedIn = {
    accessToken: () => "access-token",
    readProfile: async () => ({
      ok: true,
      data: { displayName: "  Ada  " },
    }),
  } as unknown as PlayerAuthClient;
  equal(await loadAuthenticatedDisplayName(signedIn), "Ada");
  equal(JSON.stringify(homePreview).includes("Ananya"), false);
});

test("screen arrangements follow the shell breakpoints", () => {
  equal(welcomeArrangement("bottom"), "phone");
  equal(welcomeArrangement("rail"), "wide");
  equal(entryArrangement("bottom"), "tabs");
  equal(entryArrangement("rail"), "stack");
  equal(entryArrangement("sidebar"), "columns");
  equal(transferArrangement("bottom"), "tabs");
  equal(transferArrangement("sidebar"), "stack");
  equal(homeArrangement("bottom"), "phone");
  equal(homeArrangement("rail"), "tablet");
  equal(zoneArrangement("sidebar"), "desktop");

  const phone = shellChrome(resolvePlayerRoute("/home", "web"), layout.phoneReference, "web");
  equal(phone.showBottomNav, true);
  equal(homeArrangement(phone.pattern), "phone");
  equal(phone.quirkPose, null);

  const tablet = shellChrome(resolvePlayerRoute("/home", "web"), layout.tabletReference, "web");
  equal(tablet.showRail, true);
  equal(tablet.quirkPose, "welcome");

  const bridge = shellChrome(resolvePlayerRoute("/zones", "web"), 1024, "web");
  equal(bridge.showRail, true);
  equal(zoneArrangement(bridge.pattern), "tablet");
  equal(bridge.quirkPose, "thinking");

  const desktop = shellChrome(resolvePlayerRoute("/zones", "web"), layout.desktopReference, "web");
  equal(desktop.showSidebar, true);
  equal(desktop.quirkPose, null);
  equal(
    shellChrome(resolvePlayerRoute("/enter", "web"), layout.desktopMin, "web").showSidebar,
    false,
  );
  equal(shellChrome(resolvePlayerRoute("/", "web"), 1440, "web").showLoggedOutHeader, true);
});
