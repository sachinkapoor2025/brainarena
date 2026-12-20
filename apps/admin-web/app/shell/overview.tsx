"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import { withFixture } from "../../src/fixtures";
import { useFixture } from "./admin-shell";

type IndicatorState = "real" | "empty" | "unconfigured" | "unavailable";

interface Indicator {
  value: string;
  state: IndicatorState;
  note: string;
}

interface Snapshot {
  api: { productRoutesEnabled: boolean; source: "health" };
  queues: readonly { available: boolean; status: string; depth: number | null }[];
  jobs: { available: boolean; items: readonly unknown[] };
}

const players: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No player count is stored",
};

const challenges: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No published or review total is stored",
};

const moderation: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No open-case total is stored",
};

const seasonPoints: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No season points are stored",
};

const leaderboard: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No leaderboard status is stored",
};

const budget: Indicator = {
  value: "Not configured",
  state: "unconfigured",
  note: "No cost source is connected",
};

const loadingIndicator: Indicator = {
  value: "Loading",
  state: "unconfigured",
  note: "Reading the operations snapshot",
};

const unavailableIndicator: Indicator = {
  value: "Unavailable",
  state: "unavailable",
  note: "The operations service cannot be reached",
};

export function OperationalDashboard() {
  const resolution = useFixture();
  const fixtureId = resolution.status === "selected" ? resolution.fixture.id : null;
  const dlqHref = withFixture("/dlq", fixtureId);
  const moderationHref = withFixture("/moderation", fixtureId);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await readOperations();
      if (!active) {
        return;
      }
      if (!loaded.ok) {
        setSnapshot(null);
        setPhase("unavailable");
        return;
      }
      setSnapshot(loaded.data);
      setPhase("ready");
    })();
    return () => {
      active = false;
    };
  }, []);

  const queues = queueIndicator(snapshot, phase);
  const jobs = jobsIndicator(snapshot, phase);
  const routes = routeIndicator(snapshot, phase);

  return (
    <div className="ops">
      <div className="ops-desktop">
        <header className="ops-header">
          <div>
            <span className="ops-crumb">Overview / Control Centre</span>
            <h1>Operational Dashboard</h1>
          </div>
          <div className="ops-header-tools">
            <form role="search" onSubmit={keepField}>
              <input
                type="search"
                name="q"
                placeholder="Search is not configured"
                aria-label="Search is not configured"
                className="ops-search"
                disabled
              />
            </form>
            <span className="ops-season">Seasons not configured</span>
          </div>
        </header>
        <div className="ops-main">
          <section className="ops-kpis" aria-label="Operational indicators">
            <Kpi label="Registered / Active" indicator={players} />
            <Kpi label="Challenges (Pub / Review)" indicator={challenges} />
            <Kpi label="Moderation & Appeals" indicator={moderation} />
            <Kpi label="Queue & DLQ" indicator={queues} />
          </section>
          <div className="ops-split">
            <section className="ops-panel" aria-labelledby="ops-alerts-title">
              <div className="ops-panel-head">
                <h2 id="ops-alerts-title">Critical Operational Alerts</h2>
                <span className="ops-muted-mono">No live alert time is stored</span>
              </div>
              <div>
                <div className="ops-alert">
                  <div>
                    <span className="ops-tag" data-tone="muted">
                      QUEUES
                    </span>
                    <span className="ops-alert-copy">{queues.value}</span>
                  </div>
                  <Link className="ops-action" href={dlqHref}>
                    Open DLQ
                  </Link>
                </div>
                <div className="ops-alert">
                  <div>
                    <span className="ops-tag" data-tone="muted">
                      MODERATION
                    </span>
                    <span className="ops-alert-copy">{moderation.value}</span>
                  </div>
                  <Link className="ops-action" href={moderationHref}>
                    Open moderation
                  </Link>
                </div>
                <div className="ops-alert">
                  <div>
                    <span className="ops-tag" data-tone="muted">
                      JOBS
                    </span>
                    <span className="ops-alert-copy">{jobs.value}</span>
                  </div>
                  <span className="ops-state-word" data-state={routes.state}>
                    Product routes: {routes.value}
                  </span>
                </div>
              </div>
            </section>
            <aside className="ops-summary" aria-labelledby="ops-summary-title">
              <h2 id="ops-summary-title">Points & AWS Summary</h2>
              <SummaryRow label="Season points" indicator={seasonPoints} />
              <SummaryRow label="Leaderboard" indicator={leaderboard} />
              <SummaryRow label="AWS budget" indicator={budget} divided />
              <p className="ops-summary-note">{budget.note}</p>
            </aside>
          </div>
        </div>
      </div>

      <div className="ops-tablet">
        <div className="ops-tablet-main">
          <section className="ops-tablet-kpis" aria-label="Operational indicators">
            <CompactKpi label="Players" indicator={players} />
            <CompactKpi label="Challenges" indicator={challenges} />
            <CompactKpi label="Moderation" indicator={moderation} />
            <CompactKpi label="Queues" indicator={queues} />
          </section>
          <section className="ops-tablet-panels">
            <article className="ops-note-card">
              <h1>Queue & Moderation Health</h1>
              <span>Queues: {queues.value}</span>
              <span>Moderation: {moderation.value}</span>
              <span>Challenges: {challenges.value}</span>
              <span>Jobs: {jobs.value}</span>
            </article>
            <article className="ops-note-card">
              <h2>System and budget</h2>
              <span>Product routes: {routes.value}</span>
              <span>Season points: {seasonPoints.value}</span>
              <span>Leaderboard: {leaderboard.value}</span>
              <span>AWS budget: {budget.value}</span>
            </article>
          </section>
        </div>
      </div>

      <div className="ops-mobile">
        <div className="ops-mobile-main">
          <section className="ops-mobile-kpis" aria-label="Operational indicators">
            <CompactKpi label="Players" indicator={players} />
            <CompactKpi label="Challenges" indicator={challenges} />
            <CompactKpi label="Moderation" indicator={moderation} />
            <CompactKpi label="Queues" indicator={queues} />
          </section>
          <article className="ops-note-card">
            <div className="ops-health-head">
              <span className="ops-health-label">Queues and product routes</span>
              <span className="ops-state-word" data-state={routes.state}>
                Product routes: {routes.value}
              </span>
            </div>
            <span>Queues: {queues.value}</span>
            <span>Moderation: {moderation.value}</span>
            <span>Jobs: {jobs.value}</span>
          </article>
          <article className="ops-budget">
            <div>
              <span className="ops-kpi-label">AWS budget</span>
              <span className="ops-budget-copy">Season points: {seasonPoints.value}</span>
              <span className="ops-budget-copy">Leaderboard: {leaderboard.value}</span>
              <span className="ops-budget-copy">{budget.note}</span>
            </div>
            <span className="ops-tag" data-tone="muted">
              {budget.value}
            </span>
          </article>
        </div>
      </div>
    </div>
  );
}

function queueIndicator(
  snapshot: Snapshot | null,
  phase: "loading" | "ready" | "unavailable",
): Indicator {
  if (phase === "loading") {
    return loadingIndicator;
  }
  if (phase === "unavailable" || snapshot === null) {
    return unavailableIndicator;
  }
  const queue = snapshot.queues.find((item) => item.available && item.depth !== null);
  if (queue === undefined || queue.depth === null) {
    return {
      value: "Not configured",
      state: "unconfigured",
      note: "No queue depth is stored",
    };
  }
  return { value: String(queue.depth), state: "real", note: "Queue depth" };
}

function jobsIndicator(
  snapshot: Snapshot | null,
  phase: "loading" | "ready" | "unavailable",
): Indicator {
  if (phase === "loading") {
    return loadingIndicator;
  }
  if (phase === "unavailable" || snapshot === null) {
    return unavailableIndicator;
  }
  return collectionState(snapshot.jobs.available, snapshot.jobs.items.length, "Jobs");
}

function routeIndicator(
  snapshot: Snapshot | null,
  phase: "loading" | "ready" | "unavailable",
): Indicator {
  if (phase === "loading") {
    return loadingIndicator;
  }
  if (phase === "unavailable" || snapshot === null) {
    return unavailableIndicator;
  }
  return {
    value: snapshot.api.productRoutesEnabled ? "Enabled" : "Disabled",
    state: "real",
    note: "Product routes",
  };
}

function collectionState(available: boolean, count: number, label: string): Indicator {
  if (!available) {
    return { value: "Not configured", state: "unconfigured", note: `${label} are not configured` };
  }
  if (count === 0) {
    return { value: "No records", state: "empty", note: `${label} have no records` };
  }
  return { value: String(count), state: "real", note: label };
}

function Kpi({ label, indicator }: { label: string; indicator: Indicator }) {
  return (
    <article className="ops-kpi" data-state={indicator.state}>
      <span className="ops-kpi-label">{label}</span>
      <span className="ops-kpi-value" data-state={indicator.state}>
        {indicator.value}
      </span>
      <span className="ops-kpi-note" data-state={indicator.state}>
        {indicator.note}
      </span>
    </article>
  );
}

function CompactKpi({ label, indicator }: { label: string; indicator: Indicator }) {
  return (
    <article className="ops-compact">
      <span className="ops-kpi-label">{label}</span>
      <span className="ops-compact-value" data-state={indicator.state}>
        {indicator.value}
      </span>
    </article>
  );
}

function SummaryRow({
  label,
  indicator,
  divided,
}: {
  label: string;
  indicator: Indicator;
  divided?: boolean;
}) {
  return (
    <div className={divided ? "ops-summary-row ops-summary-divided" : "ops-summary-row"}>
      <span>{label}</span>
      <span className="ops-summary-value" data-state={indicator.state}>
        {indicator.value}
      </span>
    </div>
  );
}

function keepField(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
}

async function readOperations(): Promise<{ ok: true; data: Snapshot } | { ok: false }> {
  try {
    const response = await adminApiFetch("/api/operations", { cache: "no-store" });
    const body = (await response.json()) as { ok?: boolean; data?: Snapshot };
    if (!response.ok || body.ok !== true || body.data === undefined) {
      return { ok: false };
    }
    return { ok: true, data: body.data };
  } catch {
    return { ok: false };
  }
}
