"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { layout } from "@brainarena/ui-tokens";
import { adminApiFetch } from "../../src/admin-browser";
import type { EnvironmentState } from "../../src/environment";
import {
  developmentFixtures,
  resolveDevelopmentFixture,
  withFixture,
  type FixtureResolution,
} from "../../src/fixtures";
import { navigationGroups } from "../../src/routes";
import { EnvironmentBadge } from "./environment-badge";

const FixtureContext = createContext<{
  environment: EnvironmentState;
  resolution: FixtureResolution;
} | null>(null);

function usePreviewContext() {
  const value = useContext(FixtureContext);
  if (value === null) {
    throw new Error("Development fixture context is missing.");
  }
  return value;
}

export function useFixture(): FixtureResolution {
  return usePreviewContext().resolution;
}

export function usePreviewEnvironment(): EnvironmentState {
  return usePreviewContext().environment;
}

export function AdminShell({
  environment,
  children,
}: {
  environment: EnvironmentState;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const resolution = resolveDevelopmentFixture({
    fixture: params.get("fixture"),
    role: params.get("role"),
    environment,
  });
  const fixtureId = resolution.status === "selected" ? resolution.fixture.id : null;
  const [open, setOpen] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [roleLabel, setRoleLabel] = useState("Role: checking session");
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const rejectTitleId = useId();

  useEffect(() => {
    const bar = topbarRef.current;
    if (bar === null) {
      return;
    }
    const apply = () => {
      document.documentElement.style.setProperty("--ba-topbar", `${bar.offsetHeight}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const query = window.matchMedia(`(min-width: ${layout.desktopMin}px)`);
    const apply = () => {
      setDesktop(query.matches);
      if (query.matches) {
        setOpen(false);
      }
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    void adminApiFetch("/api/session").then(async (response) => {
      const body = (await response.json()) as {
        ok?: boolean;
        data?: { signedIn?: boolean; role?: string; expired?: boolean; unavailable?: boolean };
      };
      if (response.status === 503 || body.data?.unavailable === true) {
        setRoleLabel("Role: session unavailable");
        setSessionMessage("Authentication is unavailable.");
        setSessionReady(false);
        return;
      }
      if (body.ok === true && body.data?.signedIn === true && body.data.role !== undefined) {
        setRoleLabel(`Role: ${body.data.role}`);
        setSessionMessage(null);
        setSessionReady(true);
        return;
      }
      router.replace(body.data?.expired === true ? "/login?expired=1" : "/login");
    });
  }, [router]);

  async function logout() {
    const response = await adminApiFetch("/api/session/logout", { method: "POST" });
    router.replace(response.ok ? "/login" : "/login?signout=incomplete");
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    firstLinkRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const inert = !desktop && !open;
  const overview = pathname === "/";
  const fixtureControls = (
    <FixtureControls
      pathname={pathname}
      fixtureId={fixtureId}
      resolution={resolution}
      rejectTitleId={rejectTitleId}
    />
  );

  return (
    <FixtureContext.Provider value={{ environment, resolution }}>
      <div className="shell" data-surface={overview ? "overview" : "module"}>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <nav
          id="admin-navigation"
          className="nav"
          aria-label="Admin"
          data-open={open ? "true" : "false"}
          inert={inert ? true : undefined}
        >
          <div className="nav-body">
            <div className="brand">
              <p className="brand-name">BrainArena Ops</p>
              <div className="sidebar-badge">
                <EnvironmentBadge environment={environment} />
              </div>
            </div>
            <div className="nav-links">
              {navigationGroups().map((group) => (
                <div key={group.group} role="group" aria-labelledby={groupId(group.group)}>
                  <p id={groupId(group.group)} className="group-label">
                    {group.group}
                  </p>
                  <ul>
                    {group.routes.map((route, index) => (
                      <li key={route.path}>
                        <Link
                          ref={group.group === "Account" && index === 0 ? firstLinkRef : undefined}
                          href={
                            route.path === "/login" ? "/login" : withFixture(route.path, fixtureId)
                          }
                          aria-current={pathname === route.path ? "page" : undefined}
                        >
                          {route.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
          <div className="ops-account">
            <span className="ops-account-name">Signed in</span>
            <span className="ops-account-role">{roleLabel}</span>
            <button className="btn" type="button" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        </nav>
        {open && !desktop ? (
          <button
            type="button"
            className="backdrop"
            aria-label="Close menu"
            onClick={() => {
              setOpen(false);
              menuRef.current?.focus();
            }}
          />
        ) : null}
        <div className="workspace">
          <header ref={topbarRef} className={overview ? "topbar ops-topbar" : "topbar"}>
            <button
              ref={menuRef}
              type="button"
              className={overview ? "menu-button ops-menu" : "menu-button"}
              aria-expanded={open}
              aria-controls="admin-navigation"
              aria-label={overview ? (open ? "Close admin menu" : "Open admin menu") : undefined}
              onClick={() => setOpen((value) => !value)}
            >
              {overview ? <MenuGlyph /> : open ? "Close menu" : "Open menu"}
            </button>
            {overview ? (
              <>
                <div className="ops-brand-mobile">
                  <p className="product">Ops Overview</p>
                  <p className="ops-mobile-role">{roleLabel}</p>
                </div>
                <div className="ops-tablet-brand">
                  <p className="product">BrainArena Ops</p>
                  <EnvironmentBadge environment={environment} />
                </div>
                <div className="ops-mobile-badge header-badge">
                  <EnvironmentBadge environment={environment} />
                </div>
                <p className="ops-role-side">{roleLabel}</p>
              </>
            ) : (
              <>
                <p className="product">BrainArena Ops</p>
                <div className="header-badge">
                  <EnvironmentBadge environment={environment} />
                </div>
                <p className="role-label">{roleLabel}</p>
              </>
            )}
          </header>
          {fixtureControls}
          <main id="main">
            {sessionReady ? (
              children
            ) : (
              <p className="main">{sessionMessage ?? "Checking session."}</p>
            )}
          </main>
        </div>
      </div>
    </FixtureContext.Provider>
  );
}

function groupId(group: string): string {
  return `nav-group-${group.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

function MenuGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z" />
    </svg>
  );
}

function FixtureControls({
  pathname,
  fixtureId,
  resolution,
  rejectTitleId,
}: {
  pathname: string;
  fixtureId: string | null;
  resolution: FixtureResolution;
  rejectTitleId: string;
}) {
  return (
    <div className="fixtures">
      {resolution.status === "closed" ? (
        <p>Development fixtures are unavailable. No administrator is signed in.</p>
      ) : (
        <>
          <p>Development fixture. This does not sign anyone in.</p>
          <ul aria-label="Development fixtures">
            <li>
              <Link
                className="fixture-link"
                href={pathname}
                aria-current={fixtureId === null ? "true" : undefined}
              >
                None
              </Link>
            </li>
            {developmentFixtures.map((item) => (
              <li key={item.id}>
                <Link
                  className="fixture-link"
                  href={withFixture(pathname, item.id)}
                  aria-current={fixtureId === item.id ? "true" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          {resolution.status === "rejected" ? (
            <section className="denied" role="alert" aria-labelledby={rejectTitleId}>
              <h2 id={rejectTitleId}>Access denied</h2>
              <p>{resolution.reason}</p>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
