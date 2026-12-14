import { equal } from "node:assert/strict";
import { test } from "node:test";
import { layout } from "@brainarena/ui-tokens";
import { activeDestination, resolvePlayerRoute, shellChrome, shellDestinations } from "./routes.ts";

const inventory = [
  ["/enter", "enter"],
  ["/guest/transfer", "transfer"],
  ["/home", "home"],
  ["/zones", "zones"],
  ["/zones/mystery", "zone"],
  ["/zones/funny", "zone"],
  ["/zones/idea-lab", "zone"],
  ["/zones/puzzle", "zone"],
  ["/zones/what-if", "zone"],
  ["/challenges/daily-42", "challenge"],
  ["/leaderboards", "leaderboards"],
  ["/leaderboards/country", "country-leaderboard"],
  ["/achievements", "achievements"],
  ["/profile", "profile"],
  ["/settings/privacy", "privacy"],
  ["/settings/ai", "ai"],
  ["/notifications", "notifications"],
  ["/security", "security"],
  ["/account/deletion", "deletion"],
  ["/reports", "reports"],
] as const;

test("route resolution covers the player inventory", () => {
  equal(resolvePlayerRoute("/", "native").id, "welcome");
  equal(resolvePlayerRoute("/", "web").id, "web-home");
  equal(resolvePlayerRoute("/?section=scoring", "web").section, "scoring");
  for (const [path, id] of inventory) {
    equal(resolvePlayerRoute(path, "web").id, id, path);
  }
  equal(resolvePlayerRoute("/zones/mystery/", "native").params.zone, "mystery");
  equal(resolvePlayerRoute("/challenges/daily-42", "native").params.id, "daily-42");
});

test("unknown routes stay on the not-found destination", () => {
  equal(resolvePlayerRoute("/missing", "web").id, "not-found");
  equal(resolvePlayerRoute("/zones/unknown", "native").id, "not-found");
  equal(resolvePlayerRoute("/settings", "web").id, "not-found");
  equal(resolvePlayerRoute("/challenges/", "web").id, "not-found");
  equal(resolvePlayerRoute(":::", "web").id, "not-found");
});

test("navigation destinations follow the viewport shell", () => {
  equal(
    shellDestinations("bottom")
      .map((item) => item.label)
      .join(","),
    "Home,Explore,Ranks,Profile",
  );
  equal(
    shellDestinations("rail")
      .map((item) => item.label)
      .join(","),
    "Home,Zones,Ranks,Profile",
  );
  equal(
    shellDestinations("sidebar")
      .map((item) => item.label)
      .join(","),
    "Home,Game Zones,Leaderboards,Achievements,Profile,Settings",
  );
  equal(activeDestination("zones", "bottom"), "explore");
  equal(activeDestination("zone", "rail"), "zones");
  equal(activeDestination("country-leaderboard", "sidebar"), "leaderboards");
  equal(activeDestination("achievements", "bottom"), null);
  equal(activeDestination("achievements", "rail"), "profile");
  equal(activeDestination("privacy", "sidebar"), "settings");
  equal(activeDestination("challenge", "sidebar"), null);
});

test("phone, tablet, and desktop shells select the approved chrome", () => {
  const homePhone = shellChrome(
    resolvePlayerRoute("/home", "native"),
    layout.phoneReference,
    "native",
  );
  equal(homePhone.showBottomNav, true);
  equal(homePhone.showRail, false);
  equal(homePhone.showSidebar, false);
  equal(homePhone.showBackHeader, false);
  equal(homePhone.activeDestination, "home");

  const challengePhone = shellChrome(
    resolvePlayerRoute("/challenges/daily-42", "native"),
    430,
    "native",
  );
  equal(challengePhone.showBottomNav, false);
  equal(challengePhone.showBackHeader, true);
  equal(challengePhone.backTarget, "/zones");
  equal(challengePhone.quirkPose, "thinking");
  equal(challengePhone.showQuirkPanel, false);

  const belowTablet = shellChrome(resolvePlayerRoute("/home", "web"), layout.tabletMin - 1, "web");
  equal(belowTablet.pattern, "bottom");
  equal(belowTablet.showBottomNav, true);

  const tablet = shellChrome(resolvePlayerRoute("/home", "web"), layout.tabletMin, "web");
  equal(tablet.showRail, true);
  equal(tablet.showBottomNav, false);
  equal(
    shellChrome(resolvePlayerRoute("/home", "web"), layout.tabletReference, "web").showRail,
    true,
  );
  equal(shellChrome(resolvePlayerRoute("/zones", "web"), 1024, "web").showRail, true);
  equal(shellChrome(resolvePlayerRoute("/profile", "web"), 1279, "web").showRail, true);

  const accountTablet = shellChrome(
    resolvePlayerRoute("/notifications", "native"),
    layout.tabletReference,
    "native",
  );
  equal(accountTablet.showRail, false);
  equal(accountTablet.showBackHeader, true);
  equal(accountTablet.backTarget, "/profile");
  equal(accountTablet.contentMaxWidth, layout.tabletReference);

  const desktop = shellChrome(resolvePlayerRoute("/home", "web"), layout.desktopMin, "web");
  equal(desktop.showSidebar, true);
  equal(desktop.showRail, false);
  equal(desktop.showBottomNav, false);
  equal(
    shellChrome(resolvePlayerRoute("/home", "web"), layout.desktopReference, "web").showSidebar,
    true,
  );

  const challengeDesktop = shellChrome(
    resolvePlayerRoute("/challenges/daily-42", "web"),
    layout.desktopReference,
    "web",
  );
  equal(challengeDesktop.showSidebar, true);
  equal(challengeDesktop.showBackHeader, false);
  equal(challengeDesktop.showQuirkPanel, true);
  equal(challengeDesktop.quirkPose, "thinking");
});

test("logged-out web keeps its own header and native welcome does not", () => {
  const loggedOut = shellChrome(resolvePlayerRoute("/", "web"), layout.desktopReference, "web");
  equal(loggedOut.showLoggedOutHeader, true);
  equal(loggedOut.showSidebar, false);
  equal(loggedOut.showBottomNav, false);
  equal(loggedOut.quirkPose, "welcome");

  const loggedOutPhone = shellChrome(resolvePlayerRoute("/", "web"), layout.phoneReference, "web");
  equal(loggedOutPhone.showLoggedOutHeader, true);
  equal(loggedOutPhone.showBottomNav, false);

  const welcome = shellChrome(resolvePlayerRoute("/", "native"), layout.phoneReference, "native");
  equal(welcome.showLoggedOutHeader, false);
  equal(welcome.showBottomNav, false);
  equal(welcome.showBackHeader, false);
  equal(welcome.quirkPose, "welcome");

  const enterDesktop = shellChrome(resolvePlayerRoute("/enter", "web"), layout.desktopMin, "web");
  equal(enterDesktop.showSidebar, false);
  equal(enterDesktop.showLoggedOutHeader, false);
  equal(enterDesktop.showBackHeader, true);
});
