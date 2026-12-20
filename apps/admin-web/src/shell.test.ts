import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { layout } from "@brainarena/ui-tokens";
import { adminRoutes, navigationGroups, navigationGroupsForSession, shellMode } from "./routes.ts";

const adminWebRoot = new URL("../", import.meta.url);

describe("admin routes", () => {
  it("exposes the 12 approved routes and keeps appeals and DLQ separate", () => {
    assert.deepEqual(
      adminRoutes.map((route) => route.path),
      [
        "/login",
        "/",
        "/content",
        "/games",
        "/achievements",
        "/players",
        "/moderation",
        "/appeals",
        "/operations",
        "/dlq",
        "/audit",
        "/platform",
      ],
    );
    const groups = navigationGroups();
    const grouped = groups.flatMap((group) => group.routes.map((route) => route.path));
    assert.deepEqual(
      grouped,
      adminRoutes.map((route) => route.path),
    );
    assert.equal(
      groups.some((group) => group.routes.length === 1 && group.routes[0]?.path === "/appeals"),
      false,
    );
    const moderation = groups.find((group) => group.group === "Moderation & Appeals");
    const operations = groups.find((group) => group.group === "Operations & DLQ");
    assert.deepEqual(
      moderation?.routes.map((route) => route.path),
      ["/moderation", "/appeals"],
    );
    assert.deepEqual(
      operations?.routes.map((route) => route.path),
      ["/operations", "/dlq"],
    );
  });
});

describe("shell mode", () => {
  it("selects drawer, top bar, and sidebar at the approved widths", () => {
    assert.equal(shellMode(390), "drawer");
    assert.equal(shellMode(layout.tabletMin - 1), "drawer");
    assert.equal(shellMode(layout.tabletMin), "topbar");
    assert.equal(shellMode(834), "topbar");
    assert.equal(shellMode(layout.desktopMin - 1), "topbar");
    assert.equal(shellMode(1280), "sidebar");
    assert.equal(shellMode(layout.desktopMin), "sidebar");
  });

  it("keeps the stylesheet on the same breakpoints and off a production default", () => {
    const css = readFileSync(new URL("app/globals.css", adminWebRoot), "utf8");
    assert.ok(css.includes(`min-width: ${layout.tabletMin}px`));
    assert.ok(css.includes(`min-width: ${layout.desktopMin}px`));
    assert.ok(css.includes('data-environment="UNCONFIGURED"'));
    assert.equal(/content:\s*["']PROD["']/.test(css), false);
    assert.ok(css.includes('.shell[data-surface="overview"]'));
    assert.equal(css.includes(".group-label {\n  display: none;"), false);
    assert.ok(css.includes(".nav a:hover"));
    assert.ok(css.includes(".nav a:focus-visible"));
    assert.ok(css.includes("grid-template-columns: var(--ba-sidebar) minmax(0, 1fr)"));
    assert.equal(/\.shell\[data-surface="overview"\]\s*\{[^}]*max-width\s*:/.test(css), false);
    assert.equal(/\.shell\[data-surface="overview"\]\s*\{[^}]*margin:\s*0 auto/.test(css), false);
  });
});

describe("operational overview", () => {
  it("renders the operational dashboard instead of a route inventory", () => {
    const page = readFileSync(new URL("app/(workspace)/page.tsx", adminWebRoot), "utf8");
    const overview = readFileSync(new URL("app/shell/overview.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("Navigation groups"), false);
    assert.equal(page.includes("OperationalDashboard"), true);
    assert.equal(overview.includes("Operational Dashboard"), true);
    assert.equal(overview.includes("Critical Operational Alerts"), true);
    assert.equal(overview.includes("Points & AWS Summary"), true);
    assert.equal(overview.includes("Queue & Moderation Health"), true);
    assert.equal(overview.includes("Not configured"), true);
    assert.equal(overview.includes("Unavailable"), true);
    assert.equal(overview.includes("No records"), true);
    assert.equal(overview.includes("/api/operations"), true);
    assert.equal(overview.includes("148,920"), false);
    assert.equal(overview.includes("34,110"), false);
    assert.equal(overview.includes("4,820,410"), false);
    assert.equal(overview.includes("HEALTHY"), false);
    assert.equal(overview.includes("$1,840"), false);
    assert.equal(overview.includes("312 / 7"), false);
    assert.equal(overview.includes("Vikram Mehta"), false);
  });
});

describe("login module", () => {
  it("collects credentials and does not keep the access token in the browser", () => {
    const panel = readFileSync(new URL("app/shell/login-panel.tsx", adminWebRoot), "utf8");
    assert.equal(panel.includes('type="email"'), true);
    assert.equal(panel.includes("PasswordField"), true);
    assert.equal(panel.includes("passwordVisible"), true);
    assert.equal(panel.includes("/api/session"), true);
    assert.equal(panel.includes("Create Account"), true);
    assert.equal(panel.includes("/register"), true);
    assert.equal(panel.includes("pendingAdministratorAccess"), true);
    assert.equal(panel.includes("The access token could not be revoked."), true);
    assert.equal(panel.includes("localStorage"), false);
    assert.equal(panel.includes("accessToken"), false);
    assert.equal(panel.includes("Cognito is not connected"), false);
    assert.equal(panel.includes("does not sign anyone in"), false);
  });
});

describe("password field", () => {
  it("keeps an accessible visibility toggle inside the password control", () => {
    const field = readFileSync(new URL("app/shell/password-field.tsx", adminWebRoot), "utf8");
    const css = readFileSync(new URL("app/globals.css", adminWebRoot), "utf8");
    assert.equal(field.includes('type="button"'), true);
    assert.equal(field.includes("aria-label={toggleLabel}"), true);
    assert.equal(field.includes("aria-pressed={props.visible}"), true);
    assert.equal(field.includes("passwordFieldType(props.visible)"), true);
    assert.equal(field.includes("props.onChange(event.target.value)"), true);
    assert.equal(css.includes(".field-password-toggle"), true);
    assert.equal(css.includes(".field-password .field-control"), true);
  });
});

describe("register module", () => {
  it("collects name, work email, and password without a role selector", () => {
    const page = readFileSync(new URL("app/register/page.tsx", adminWebRoot), "utf8");
    const panel = readFileSync(new URL("app/shell/register-panel.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("RegisterPanel"), true);
    assert.equal(panel.includes('name="name"'), true);
    assert.equal(panel.includes('type="email"'), true);
    assert.equal(panel.includes("Confirm password"), true);
    assert.equal(panel.includes("PasswordField"), true);
    assert.equal(panel.includes("passwordVisible"), true);
    assert.equal(panel.includes("confirmPasswordVisible"), true);
    assert.equal(panel.includes("official company email"), true);
    assert.equal(panel.includes("/api/register"), true);
    assert.equal(panel.includes("/api/register/confirm"), true);
    assert.equal(panel.includes("pendingAdministratorAccess"), true);
    assert.equal(panel.includes("Awaiting administrator access"), true);
    assert.equal(panel.includes("super_admin"), false);
    assert.equal(panel.includes("content_manager"), false);
    assert.equal(panel.includes("localStorage"), false);
    assert.equal(panel.includes("accessToken"), false);
  });
});

describe("workspace gate", () => {
  it("does not treat a non-empty cookie as authentication", () => {
    const layout = readFileSync(new URL("app/(workspace)/layout.tsx", adminWebRoot), "utf8");
    const shell = readFileSync(new URL("app/shell/admin-shell.tsx", adminWebRoot), "utf8");
    assert.equal(layout.includes("probeWorkspaceSession"), true);
    assert.equal(layout.includes("does not authenticate the caller"), true);
    assert.equal(shell.includes("sessionReady"), true);
    assert.equal(shell.includes("/api/session"), true);
  });
});

describe("authenticated layout", () => {
  it("removes the development role switcher from the application shell", () => {
    const shell = readFileSync(new URL("app/shell/admin-shell.tsx", adminWebRoot), "utf8");
    const overview = readFileSync(new URL("app/shell/overview.tsx", adminWebRoot), "utf8");
    assert.equal(shell.includes("Development fixture. This does not sign anyone in."), false);
    assert.equal(shell.includes("Development fixtures"), false);
    assert.equal(shell.includes("fixture-link"), false);
    assert.equal(shell.includes("Content Manager"), false);
    assert.equal(shell.includes("Super Admin"), false);
    assert.equal(overview.includes("useFixture"), false);
    assert.equal(overview.includes("withFixture"), false);
  });

  it("shows the signed-in account header and hides Login", () => {
    const shell = readFileSync(new URL("app/shell/admin-shell.tsx", adminWebRoot), "utf8");
    const signedIn = navigationGroupsForSession(true).flatMap((group) =>
      group.routes.map((route) => route.path),
    );
    assert.equal(signedIn.includes("/login"), false);
    assert.equal(signedIn.includes("/"), true);
    assert.equal(signedIn.includes("/platform"), true);
    assert.equal(shell.includes("Welcome, ${firstName}"), true);
    assert.equal(shell.includes("account.name"), true);
    assert.equal(shell.includes("roleBadge(account.role)"), true);
    assert.equal(shell.includes("Sign out"), true);
    assert.equal(shell.includes("ops-account"), false);
    assert.equal(shell.includes('href="/login"'), false);
  });

  it("shows Login and hides Sign out when signed out", () => {
    const login = readFileSync(new URL("app/login/page.tsx", adminWebRoot), "utf8");
    const register = readFileSync(new URL("app/register/page.tsx", adminWebRoot), "utf8");
    const signedOut = navigationGroupsForSession(false).flatMap((group) =>
      group.routes.map((route) => route.path),
    );
    assert.deepEqual(signedOut, ["/login"]);
    assert.equal(login.includes('href="/login"'), true);
    assert.equal(login.includes("Login"), true);
    assert.equal(login.includes("Sign out"), false);
    assert.equal(register.includes('href="/login"'), true);
    assert.equal(register.includes("Sign out"), false);
  });

  it("keeps the account header usable at desktop and mobile widths", () => {
    const css = readFileSync(new URL("app/globals.css", adminWebRoot), "utf8");
    assert.equal(css.includes(".account-header"), true);
    assert.equal(css.includes(".account-signout"), true);
    assert.equal(css.includes(".account-role"), true);
    assert.equal(css.includes("@media (max-width: 767px)"), true);
    assert.equal(css.includes(".account-signout {\n  flex: 0 0 auto;"), true);
    assert.equal(/\.account-signout\s*\{[^}]*display:\s*none/.test(css), false);
    assert.equal(css.includes(".topbar {\n    display: flex;"), true);
  });
});

describe("operations module", () => {
  it("shows unconfigured queues and does not invent a job or an action", () => {
    const page = readFileSync(new URL("app/(workspace)/operations/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/operations.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("OperationsScreen"), true);
    assert.equal(screen.includes("Operations &amp; Background Jobs"), true);
    assert.equal(screen.includes("Operations &amp; Queues"), true);
    assert.equal(screen.includes("Depth: unavailable"), true);
    assert.equal(screen.includes("No job is stored"), true);
    assert.equal(screen.includes("No execution is recorded"), true);
    assert.equal(screen.includes("Notification delivery"), true);
    assert.equal(screen.includes("Email delivery"), true);
    assert.equal(screen.includes("Product routes"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("Correlation: not recorded"), true);
    assert.equal(screen.includes("/api/operations"), true);
    assert.equal(screen.includes("job_88412"), false);
    assert.equal(screen.includes("HEALTHY"), false);
    assert.equal(screen.includes("MasteryRecalc"), false);
    assert.equal(/retry a job/.test(screen), true);
    assert.equal(screen.includes('method: "POST"'), false);
  });
});

describe("dlq module", () => {
  it("shows an unconfigured chain and does not invent a failed job", () => {
    const page = readFileSync(new URL("app/(workspace)/dlq/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/dlq.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("DlqScreen"), true);
    assert.equal(screen.includes("DLQ Redrive &amp; Replacement Chain"), true);
    assert.equal(screen.includes("DLQ &amp; Recovery"), true);
    assert.equal(screen.includes("No failed job is stored"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("Final override unavailable"), true);
    assert.equal(screen.includes("/api/dlq"), true);
    assert.equal(screen.includes("job_88412"), false);
    assert.equal(screen.includes("EXHAUSTED"), false);
    assert.equal(screen.includes('method: "POST"'), false);
    assert.equal(screen.includes("disabled"), true);
  });
});

describe("audit module", () => {
  it("does not present an unverified chain as healthy", () => {
    const page = readFileSync(new URL("app/(workspace)/audit/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/audit.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("AuditScreen"), true);
    assert.equal(screen.includes("Audit &amp; Hash-Chain Integrity"), true);
    assert.equal(screen.includes("Audit &amp; Integrity"), true);
    assert.equal(screen.includes("Not verified"), true);
    assert.equal(screen.includes("Not checked"), true);
    assert.equal(screen.includes("No audit record is listed"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("/api/audit"), true);
    assert.equal(screen.includes("HEALTHY"), false);
    assert.equal(screen.includes("CHECKPOINT_VERIFIED"), false);
    assert.equal(screen.includes("9f8c"), false);
    assert.equal(screen.includes('method: "POST"'), false);
    assert.equal(screen.includes("disabled"), true);
  });
});

describe("platform module", () => {
  it("shows the permission map and does not invent a metric", () => {
    const page = readFileSync(new URL("app/(workspace)/platform/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/platform.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("PlatformScreen"), true);
    assert.equal(screen.includes("Comms, Analytics &amp; 4-Role RBAC"), true);
    assert.equal(screen.includes("Comms, RBAC &amp; Cloud"), true);
    assert.equal(screen.includes("This map does not grant"), true);
    assert.equal(screen.includes("Nobody can approve their own content"), true);
    assert.equal(screen.includes("/api/platform"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("0 drift"), false);
    assert.equal(screen.includes("46%"), false);
    assert.equal(screen.includes("Season 2026"), false);
    assert.equal(screen.includes("Staging"), false);
    assert.equal(screen.includes('method: "POST"'), false);
  });
});

describe("moderation module", () => {
  it("reads the stored queue and does not invent an enforcement action", () => {
    const page = readFileSync(new URL("app/(workspace)/moderation/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/moderation.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("ModerationScreen"), true);
    assert.equal(screen.includes("/api/moderation"), true);
    assert.equal(screen.includes('body: "{}"'), true);
    assert.equal(screen.includes("No report is stored"), true);
    assert.equal(screen.includes("Moderation unavailable"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("No challenge or content id is stored"), true);
    assert.equal(screen.includes("No reported player id is stored"), true);
    assert.equal(screen.includes("cursor"), true);
    assert.equal(screen.includes("/appeals"), true);
    assert.equal(screen.includes("CASE-4091"), false);
    assert.equal(screen.includes("ACCOUNT_SUSPENSION"), false);
    assert.equal(screen.includes("TEMPORARY_RESTRICTION"), false);
    assert.equal(screen.includes("if (saving"), true);
  });
});

describe("appeals module", () => {
  it("reads the stored queue and does not offer an appeal outcome", () => {
    const page = readFileSync(new URL("app/(workspace)/appeals/page.tsx", adminWebRoot), "utf8");
    const screen = readFileSync(new URL("app/shell/appeals.tsx", adminWebRoot), "utf8");
    assert.equal(page.includes("AppealsScreen"), true);
    assert.equal(screen.includes("Appeal outcomes are not configured"), true);
    assert.equal(screen.includes("Access restricted"), true);
    assert.equal(screen.includes("The appeal queue is not available"), true);
    assert.equal(screen.includes("No appeal is stored"), true);
    assert.equal(screen.includes("if (saving"), true);
    assert.equal(screen.includes("/resolve"), false);
    assert.equal(screen.includes("SLA target: 72h"), true);
    assert.equal(screen.includes("Conflict-of-interest guard"), true);
    assert.equal(screen.includes("/api/appeals"), true);
    assert.equal(/Uphold|Overturn|Escalate/.test(screen), false);
    assert.equal(screen.includes("outcome:"), true);
  });
});
