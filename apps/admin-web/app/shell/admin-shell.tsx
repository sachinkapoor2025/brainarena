"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { layout } from "@brainarena/ui-tokens";
import { greetingName, memberSince, roleBadge } from "../../src/account-display";
import { adminApiFetch } from "../../src/admin-browser";
import type { EnvironmentState } from "../../src/environment";
import { navigationGroupsForSession } from "../../src/routes";
import { EnvironmentBadge } from "./environment-badge";

interface AccountSession {
  readonly name: string | null;
  readonly role: string;
  readonly createdAt: string | null;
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
  const [open, setOpen] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [account, setAccount] = useState<AccountSession | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const accountTitleId = useId();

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
        data?: {
          signedIn?: boolean;
          role?: string;
          name?: string | null;
          createdAt?: string | null;
          expired?: boolean;
          unavailable?: boolean;
        };
      };
      if (response.status === 503 || body.data?.unavailable === true) {
        setAccount(null);
        setSessionMessage("Authentication is unavailable.");
        setSessionReady(false);
        return;
      }
      if (body.ok === true && body.data?.signedIn === true && body.data.role !== undefined) {
        setAccount({
          name: typeof body.data.name === "string" ? body.data.name : null,
          role: body.data.role,
          createdAt: typeof body.data.createdAt === "string" ? body.data.createdAt : null,
        });
        setSessionMessage(null);
        setSessionReady(true);
        return;
      }
      setAccount(null);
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
  const signedIn = sessionReady && account !== null;
  const groups = navigationGroupsForSession(signedIn);

  return (
    <div
      className="shell"
      data-surface={overview ? "overview" : "module"}
      data-signed-in={signedIn ? "true" : "false"}
    >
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
            {groups.map((group, groupIndex) => (
              <div key={group.group} role="group" aria-labelledby={groupId(group.group)}>
                <p id={groupId(group.group)} className="group-label">
                  {group.group}
                </p>
                <ul>
                  {group.routes.map((route, index) => (
                    <li key={route.path}>
                      <Link
                        ref={groupIndex === 0 && index === 0 ? firstLinkRef : undefined}
                        href={route.path}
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
              </div>
              <div className="ops-tablet-brand">
                <p className="product">BrainArena Ops</p>
                <EnvironmentBadge environment={environment} />
              </div>
              <div className="ops-mobile-badge header-badge">
                <EnvironmentBadge environment={environment} />
              </div>
            </>
          ) : (
            <>
              <p className="product">BrainArena Ops</p>
              <div className="header-badge">
                <EnvironmentBadge environment={environment} />
              </div>
            </>
          )}
          {signedIn && account !== null ? (
            <AccountHeader
              account={account}
              titleId={accountTitleId}
              onSignOut={() => void logout()}
            />
          ) : null}
        </header>
        <main id="main">
          {sessionReady ? (
            children
          ) : (
            <p className="main">{sessionMessage ?? "Checking session."}</p>
          )}
        </main>
      </div>
    </div>
  );
}

function AccountHeader({
  account,
  titleId,
  onSignOut,
}: {
  account: AccountSession;
  titleId: string;
  onSignOut: () => void;
}) {
  const firstName = greetingName(account.name);
  const badge = roleBadge(account.role);
  const since = memberSince(account.createdAt);
  return (
    <div className="account-header" aria-labelledby={titleId}>
      <div className="account-copy">
        <p id={titleId} className="account-greeting">
          {firstName === null ? "Welcome" : `Welcome, ${firstName}`}
        </p>
        {account.name !== null ? <p className="account-name">{account.name}</p> : null}
        <div className="account-meta">
          {badge !== null ? <span className="account-role">{badge}</span> : null}
          {since !== null ? <span className="account-since">{since}</span> : null}
        </div>
      </div>
      <button className="account-signout" type="button" onClick={onSignOut}>
        Sign out
      </button>
    </div>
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
