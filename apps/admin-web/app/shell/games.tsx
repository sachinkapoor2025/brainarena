"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

const zones = ["mystery", "funny", "idea-lab", "puzzle", "what-if"] as const;
const statuses = ["draft", "submitted", "approved", "published"] as const;

type Zone = (typeof zones)[number];
type Status = (typeof statuses)[number];

interface GameZone {
  slug: Zone;
  name: string;
  thresholds: null;
}

interface GameChallenge {
  id: string;
  version: number;
  zone: Zone;
  title: string;
  status: Status;
  reviewDecision: "approved" | "rejected" | null;
  publishedVersion: number | null;
}

interface ChallengePage {
  items: GameChallenge[];
  nextCursor: string | null;
}

interface ChallengeDetail {
  challenge: GameChallenge;
  published: { id: string; title: string; version: number; zone: Zone } | null;
}

interface DailySchedule {
  scope: "global";
  reset: "00:00:00Z";
  utcDay: string;
  nextResetAt: string;
  challengeId: null;
  assignmentId: null;
  difficulty: null;
  available: false;
  reason: string;
}

interface SeasonManagement {
  scope: "global";
  seasons: [];
  active: null;
  seasonPoints: null;
  available: false;
  reason: string;
}

interface StoredAward {
  playerId: string;
  challengeId: string;
  challengeVersion: number;
  award: { ruleVersion: string; finalScore: number; reason: string };
}

interface Failure {
  code: string;
  message: string;
}

export function GameManagementScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const zone = params.get("zone") ?? "";
  const status = params.get("status") ?? "";
  const query = params.get("q") ?? "";
  const selected = params.get("challenge");
  const [catalogue, setCatalogue] = useState<GameZone[] | null>(null);
  const [challenges, setChallenges] = useState<ChallengePage | null>(null);
  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [daily, setDaily] = useState<DailySchedule | null>(null);
  const [seasons, setSeasons] = useState<SeasonManagement | null>(null);
  const [award, setAward] = useState<StoredAward | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [ledgerFailure, setLedgerFailure] = useState<Failure | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [version, setVersion] = useState("1");

  const load = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    const search = new URLSearchParams();
    if (zone !== "") {
      search.set("zone", zone);
    }
    if (status !== "") {
      search.set("status", status);
    }
    if (query.trim() !== "") {
      search.set("q", query.trim());
    }
    const suffix = search.size === 0 ? "" : `?${search.toString()}`;
    const [zoneResult, challengeResult, dailyResult, seasonResult] = await Promise.all([
      games<GameZone[]>("/zones"),
      games<ChallengePage>(`/challenges${suffix}`),
      games<DailySchedule>("/daily"),
      games<SeasonManagement>("/seasons"),
    ]);
    const failed = [zoneResult, challengeResult, dailyResult, seasonResult].find(
      (result) => !result.ok,
    );
    if (failed !== undefined && !failed.ok) {
      setCatalogue(null);
      setChallenges(null);
      setDetail(null);
      setFailure(failed.error);
      setLoading(false);
      return;
    }
    if (!zoneResult.ok || !challengeResult.ok || !dailyResult.ok || !seasonResult.ok) {
      return;
    }
    setCatalogue(zoneResult.data);
    setChallenges(challengeResult.data);
    setDaily(dailyResult.data);
    setSeasons(seasonResult.data);
    if (selected === null) {
      setDetail(null);
      setLoading(false);
      return;
    }
    const opened = await games<ChallengeDetail>(`/challenges/${selected}`);
    if (!opened.ok) {
      setDetail(null);
      setFailure(opened.error);
      setLoading(false);
      return;
    }
    setDetail(opened.data);
    setLoading(false);
  }, [query, selected, status, zone]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function replace(next: Record<string, string>) {
    const search = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === "") {
        search.delete(key);
      } else {
        search.set(key, value);
      }
    }
    const suffix = search.size === 0 ? "" : `?${search.toString()}`;
    router.push(`/games${suffix}`);
  }

  return (
    <article className="module studio">
      <PageHeader
        crumb="Content / Game Management"
        title="Game management"
        summary="Zones, published challenges, the daily reset, the global season, and ledger lookup use stored records. Development fixtures do not authorize this page. Authoring stays in Content Studio."
      />
      <div className="module-body">
        {loading ? (
          <StatusPanel state="loading" title="Loading games" message="Reading the game service." />
        ) : null}
        {catalogue === null && failure !== null ? (
          <section className="studio-panel" aria-labelledby="zones-title">
            <h2 id="zones-title">Zones</h2>
            <StatusPanel state="unavailable" title="Games unavailable" message={failure.message} />
          </section>
        ) : null}
        {catalogue !== null ? (
          <section aria-labelledby="zones-title">
            <h2 id="zones-title">Zones</h2>
            <p>Mastery thresholds are unset. Puzzle and What If numbers are not invented.</p>
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Slug</th>
                  <th>Thresholds</th>
                </tr>
              </thead>
              <tbody>
                {catalogue.map((item) => (
                  <tr key={item.slug}>
                    <td>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => replace({ zone: item.slug })}
                      >
                        {item.name}
                      </button>
                    </td>
                    <td>{item.slug}</td>
                    <td>Unset</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="studio-cards">
              {catalogue.map((item) => (
                <article key={item.slug}>
                  <h2>{item.name}</h2>
                  <p>{item.slug} · thresholds unset</p>
                  <button type="button" onClick={() => replace({ zone: item.slug })}>
                    Show challenges
                  </button>
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {challenges !== null ? (
          <section aria-labelledby="challenges-title">
            <h2 id="challenges-title">Challenges</h2>
            <form
              key={`${zone}:${status}:${query}`}
              className="studio-filters"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                replace({
                  zone: String(data.get("zone") ?? ""),
                  status: String(data.get("status") ?? ""),
                  q: String(data.get("q") ?? ""),
                  challenge: "",
                });
              }}
            >
              <label>
                Zone
                <select name="zone" defaultValue={zone}>
                  <option value="">Any</option>
                  {zones.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select name="status" defaultValue={status}>
                  <option value="">Any</option>
                  {statuses.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input name="q" defaultValue={query} />
              </label>
              <button type="submit">Search</button>
            </form>
            {challenges.items.length === 0 ? (
              <p className="notice">No challenges are stored.</p>
            ) : null}
            <ChallengeTable items={challenges.items} onOpen={(id) => replace({ challenge: id })} />
          </section>
        ) : null}
        {detail !== null ? (
          <section className="studio-detail" aria-labelledby="challenge-detail-title">
            <h2 id="challenge-detail-title">{detail.challenge.title}</h2>
            <p>
              Version {detail.challenge.version} · {statusLabel(detail.challenge)} ·{" "}
              {detail.challenge.zone}
            </p>
            <p>
              {detail.published === null
                ? "No published challenge is stored."
                : `Published version ${String(detail.published.version)} is the public challenge.`}
            </p>
            <p>
              <a href={`/content?item=${detail.challenge.id}`}>Open in Content Studio</a>
            </p>
          </section>
        ) : null}
        {daily !== null ? (
          <section aria-labelledby="daily-title">
            <h2 id="daily-title">Daily schedule</h2>
            <p>One global daily challenge. Reset is 00:00 UTC.</p>
            <p>
              Server UTC day {daily.utcDay}. Next reset {daily.nextResetAt}. No challenge is
              assigned.
            </p>
            <p>A previous daily case stays playable in practice and awards 0 ranking points.</p>
            <p className="notice">{daily.reason}</p>
          </section>
        ) : null}
        {seasons !== null ? (
          <section aria-labelledby="seasons-title">
            <h2 id="seasons-title">Seasons</h2>
            <p>Seasons are global. This is not a separate route and not a per-zone calendar.</p>
            <p className="notice">
              Not configured. No season is stored, and season points are not a season.
            </p>
            <p>{seasons.reason}</p>
          </section>
        ) : null}
        <section aria-labelledby="ledger-title">
          <h2 id="ledger-title">Ledger investigation</h2>
          <p>Lookup is read-only. Points cannot be edited here.</p>
          <form
            className="studio-filters"
            onSubmit={(event) => {
              event.preventDefault();
              void (async () => {
                setAward(null);
                setLedgerFailure(null);
                const search = new URLSearchParams({
                  playerId: playerId.trim(),
                  challengeId: challengeId.trim(),
                  version: version.trim(),
                });
                const result = await games<StoredAward>(`/ledger?${search.toString()}`);
                if (!result.ok) {
                  setLedgerFailure(result.error);
                  return;
                }
                setAward(result.data);
              })();
            }}
          >
            <label>
              Player id
              <input
                value={playerId}
                onChange={(event) => setPlayerId(event.target.value)}
                required
              />
            </label>
            <label>
              Challenge id
              <input
                value={challengeId}
                onChange={(event) => setChallengeId(event.target.value)}
                required
              />
            </label>
            <label>
              Version
              <input
                value={version}
                onChange={(event) => setVersion(event.target.value)}
                required
              />
            </label>
            <button type="submit">Look up</button>
          </form>
          {ledgerFailure !== null ? (
            <p className="denied" role="alert">
              {ledgerFailure.message}
            </p>
          ) : null}
          {award !== null ? (
            <p>
              {award.playerId} · {award.challengeId} · version {award.challengeVersion} ·{" "}
              {award.award.ruleVersion} · {award.award.finalScore} · {award.award.reason}
            </p>
          ) : null}
        </section>
      </div>
    </article>
  );
}

function statusLabel(item: GameChallenge): string {
  return item.reviewDecision === "rejected" ? "Rejected" : item.status;
}

function ChallengeTable({
  items,
  onOpen,
}: {
  items: readonly GameChallenge[];
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      <table className="studio-table">
        <thead>
          <tr>
            <th>Title</th>
            <th>Zone</th>
            <th>Version</th>
            <th>Status</th>
            <th>Published</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <button type="button" className="text-link" onClick={() => onOpen(item.id)}>
                  {item.title}
                </button>
              </td>
              <td>{item.zone}</td>
              <td>{item.version}</td>
              <td>{statusLabel(item)}</td>
              <td>{item.publishedVersion === null ? "No" : String(item.publishedVersion)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="studio-cards">
        {items.map((item) => (
          <article key={item.id}>
            <h2>{item.title}</h2>
            <p>
              {item.zone} · version {item.version} · {statusLabel(item)} · published{" "}
              {item.publishedVersion === null ? "no" : String(item.publishedVersion)}
            </p>
            <button type="button" onClick={() => onOpen(item.id)}>
              Open
            </button>
          </article>
        ))}
      </div>
    </>
  );
}

async function games<T>(
  path: string,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(`/api/games${path}`, {
      headers: { "content-type": "application/json" },
    });
    const body = (await response.json()) as { ok: boolean; data?: T; error?: Failure };
    if (!body.ok || body.data === undefined) {
      return {
        ok: false,
        error: body.error ?? {
          code: "validation_error",
          message: "The game service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The game service is unavailable." },
    };
  }
}
