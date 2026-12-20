"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;

interface Profile {
  playerId: string;
  displayName: string;
  countryCode: string;
  ageCategory: string;
  emailVerified: boolean;
  status: string;
  privacy: {
    worldLeaderboardVisibility: boolean;
    showRegisteredCountry: boolean;
    spoilerFreeShareCards: boolean;
  };
  aiHelper: { nudges: boolean; postCaseExplanation: boolean; strictSolo: boolean };
  notifications: {
    dailyCase: boolean;
    engagement: boolean;
    promotionalEmail: boolean;
    quietHours: { enabled: boolean; start: string; end: string; timeZone: string };
  };
}

interface LookupSummary {
  playerId: string;
  displayName: string;
  countryCode: string;
  ageCategory: string;
  status: string;
}

interface Directory {
  available: boolean;
  items: LookupSummary[];
  nextCursor: null;
  reason: string;
}

interface DeviceSession {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  absoluteExpiresAt: string;
  revokedAt: string | null;
  status: "active" | "expired" | "revoked";
}

interface Award {
  definitionId: string;
  awardedAt: string;
  source: "server";
}

interface Report {
  id: string;
  target: string;
  reason: string;
  status: string;
  submittedAt: string;
}

interface Appeal {
  id: string;
  decisionId: string;
  status: string;
  submittedAt: string | null;
  slaDueAt: string | null;
  outcome: null;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

interface DeletionState {
  status: string;
  graceEndsAt: string | null;
  publicProfileVisible: boolean;
  sessionsRevoked: boolean;
}

interface Activity {
  challengesAvailable: false;
  masteryAvailable: false;
  mastery: "unconfigured";
  leaderboardAvailable: false;
  progressionAvailable: boolean;
  overall: { completedCount: number | null; points: number | null; mastery: "unconfigured" };
  zones: {
    slug: string;
    name: string;
    completedCount: number | null;
    points: number | null;
    thresholds: null;
  }[];
  reason: string;
}

interface Detail {
  player: Profile;
  deletion: DeletionState | null;
  devices: Page<DeviceSession>;
  awards: Page<Award>;
  reports: Page<Report>;
  appeals: Page<Appeal>;
  activity: Activity;
}

interface Failure {
  code: string;
  message: string;
}

export function PlayerAdministrationScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const player = params.get("player") ?? "";
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailure(null);
    const requested = player.trim();
    if (requested !== "" && !identifier.test(requested)) {
      setDirectory(null);
      setDetail(null);
      setFailure({ code: "validation_error", message: "The request is not valid." });
      setLoading(false);
      return;
    }
    const directoryPath = requested === "" ? "" : `?playerId=${encodeURIComponent(requested)}`;
    const listed = await playersApi<Directory>(directoryPath);
    if (!listed.ok) {
      setDirectory(null);
      setDetail(null);
      setFailure(listed.error);
      setLoading(false);
      return;
    }
    setDirectory(listed.data);
    if (requested === "") {
      setDetail(null);
      setLoading(false);
      return;
    }
    const opened = await playersApi<Detail>(`/${encodeURIComponent(requested)}`);
    if (!opened.ok) {
      setDetail(null);
      setFailure(opened.error);
      setLoading(false);
      return;
    }
    setDetail(opened.data);
    setLoading(false);
  }, [player]);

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
    router.push(`/players${suffix}`);
  }

  async function more(section: "devices" | "awards" | "reports" | "appeals", cursor: string) {
    if (detail === null) {
      return;
    }
    const page = await playersApi<Page<DeviceSession | Award | Report | Appeal>>(
      `/${encodeURIComponent(detail.player.playerId)}/${section}?cursor=${encodeURIComponent(cursor)}`,
    );
    if (!page.ok) {
      setFailure(page.error);
      return;
    }
    setDetail((current) => {
      if (current === null) {
        return current;
      }
      const existing = current[section];
      return {
        ...current,
        [section]: {
          items: [...existing.items, ...page.data.items],
          nextCursor: page.data.nextCursor,
        },
      };
    });
  }

  return (
    <article className="module studio">
      <PageHeader
        crumb="Players / Player ID lookup"
        title="Players"
        summary="This page looks up one player by id. A player list is not stored. Development fixtures do not authorize this page. Date of birth is not shown."
      />
      <div className="module-body">
        {failure !== null ? (
          <StatusPanel state="unavailable" title="Players unavailable" message={failure.message} />
        ) : null}
        {loading ? (
          <StatusPanel
            state="loading"
            title="Loading players"
            message="Reading the player service."
          />
        ) : null}
        <section aria-labelledby="lookup-title">
          <h2 id="lookup-title">Player ID lookup</h2>
          {directory !== null ? <p>{directory.reason}</p> : null}
          <form
            key={player}
            className="studio-filters"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              replace({ player: String(data.get("playerId") ?? "").trim() });
            }}
          >
            <label>
              Player id
              <input name="playerId" defaultValue={player} />
            </label>
            <button type="submit">Look up</button>
          </form>
          {directory !== null && directory.items.length === 0 ? (
            <p className="notice">Enter a player id. A player list is not stored.</p>
          ) : null}
          {directory !== null && directory.items.length > 0 ? (
            <>
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Display name</th>
                    <th>Country</th>
                    <th>Age category</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.items.map((item) => (
                    <tr key={item.playerId}>
                      <td>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => replace({ player: item.playerId })}
                        >
                          {item.playerId}
                        </button>
                      </td>
                      <td>{item.displayName}</td>
                      <td>{item.countryCode}</td>
                      <td>{item.ageCategory}</td>
                      <td>{item.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="studio-cards">
                {directory.items.map((item) => (
                  <article key={item.playerId}>
                    <h2>{item.displayName}</h2>
                    <p>
                      {item.playerId} · {item.countryCode} · {item.ageCategory} · {item.status}
                    </p>
                    <button type="button" onClick={() => replace({ player: item.playerId })}>
                      Open player
                    </button>
                  </article>
                ))}
              </div>
            </>
          ) : null}
        </section>
        {detail !== null ? (
          <>
            <ProfileSection player={detail.player} deletion={detail.deletion} />
            <DeviceSection
              page={detail.devices}
              onMore={(cursor) => void more("devices", cursor)}
            />
            <ActivitySection
              activity={detail.activity}
              awards={detail.awards}
              onMore={(cursor) => void more("awards", cursor)}
            />
            <ModerationSection
              reports={detail.reports}
              appeals={detail.appeals}
              onMoreReports={(cursor) => void more("reports", cursor)}
              onMoreAppeals={(cursor) => void more("appeals", cursor)}
            />
          </>
        ) : null}
      </div>
    </article>
  );
}

function ProfileSection({ player, deletion }: { player: Profile; deletion: DeletionState | null }) {
  return (
    <section aria-labelledby="profile-title">
      <h2 id="profile-title">Profile</h2>
      <p>Account creation time is not stored. Date of birth is not stored on this profile.</p>
      <dl>
        <dt>Player id</dt>
        <dd>{player.playerId}</dd>
        <dt>Display name</dt>
        <dd>{player.displayName}</dd>
        <dt>Country</dt>
        <dd>{player.countryCode}</dd>
        <dt>Age category</dt>
        <dd>{player.ageCategory}</dd>
        <dt>Email verified</dt>
        <dd>{player.emailVerified ? "Yes" : "No"}</dd>
        <dt>Account status</dt>
        <dd>{player.status}</dd>
        <dt>World leaderboard visibility</dt>
        <dd>{player.privacy.worldLeaderboardVisibility ? "Visible" : "Hidden"}</dd>
        <dt>Registered country on public profile</dt>
        <dd>{player.privacy.showRegisteredCountry ? "Shown" : "Hidden"}</dd>
        <dt>Spoiler-free share cards</dt>
        <dd>{player.privacy.spoilerFreeShareCards ? "On" : "Off"}</dd>
        <dt>AI helper</dt>
        <dd>
          Nudges {onOff(player.aiHelper.nudges)}, post-case explanation{" "}
          {onOff(player.aiHelper.postCaseExplanation)}, strict solo{" "}
          {onOff(player.aiHelper.strictSolo)}
        </dd>
        <dt>Notifications</dt>
        <dd>
          Daily case {onOff(player.notifications.dailyCase)}, engagement{" "}
          {onOff(player.notifications.engagement)}, promotional email{" "}
          {onOff(player.notifications.promotionalEmail)}, quiet hours{" "}
          {player.notifications.quietHours.enabled
            ? `${player.notifications.quietHours.start}–${player.notifications.quietHours.end} ${player.notifications.quietHours.timeZone}`
            : "off"}
        </dd>
        <dt>Deletion request</dt>
        <dd>
          {deletion === null
            ? "No deletion request is stored."
            : `${deletion.status}, grace ends ${deletion.graceEndsAt ?? "unset"}, public profile ${deletion.publicProfileVisible ? "visible" : "hidden"}, sessions ${deletion.sessionsRevoked ? "revoked" : "not revoked"}`}
        </dd>
      </dl>
      <p>
        Deletion, grace periods, bans, passwords, and sessions stay on the existing player rules.
        This page does not change them.
      </p>
    </section>
  );
}

function DeviceSection({
  page,
  onMore,
}: {
  page: Page<DeviceSession>;
  onMore: (cursor: string) => void;
}) {
  return (
    <section aria-labelledby="devices-title">
      <h2 id="devices-title">Device sessions</h2>
      {page.items.length === 0 ? <p className="notice">No device session is stored.</p> : null}
      {page.items.length > 0 ? (
        <>
          <table className="studio-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Status</th>
                <th>Created</th>
                <th>Last active</th>
                <th>Expires</th>
                <th>Revoked</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((session) => (
                <tr key={session.id}>
                  <td>{session.id}</td>
                  <td>{session.status}</td>
                  <td>{session.createdAt}</td>
                  <td>{session.lastActiveAt}</td>
                  <td>{session.absoluteExpiresAt}</td>
                  <td>{session.revokedAt ?? "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="studio-cards">
            {page.items.map((session) => (
              <article key={session.id}>
                <h2>{session.status}</h2>
                <p>
                  {session.id} · created {session.createdAt} · last active {session.lastActiveAt}
                </p>
              </article>
            ))}
          </div>
        </>
      ) : null}
      {page.nextCursor !== null ? (
        <button type="button" onClick={() => onMore(page.nextCursor ?? "")}>
          More sessions
        </button>
      ) : null}
    </section>
  );
}

function ActivitySection({
  activity,
  awards,
  onMore,
}: {
  activity: Activity;
  awards: Page<Award>;
  onMore: (cursor: string) => void;
}) {
  return (
    <section aria-labelledby="activity-title">
      <h2 id="activity-title">Activity</h2>
      <p>{activity.reason}</p>
      <p>
        Challenge history {activity.challengesAvailable ? "available" : "unavailable"}. Mastery{" "}
        unconfigured. Leaderboard rank {activity.leaderboardAvailable ? "available" : "unavailable"}
        .
      </p>
      <p>
        Overall ranked awards{" "}
        {activity.overall.completedCount === null
          ? "not recorded"
          : activity.overall.completedCount}
        . Overall points{" "}
        {activity.overall.points === null ? "not recorded" : activity.overall.points}.
      </p>
      <table className="studio-table">
        <thead>
          <tr>
            <th>Zone</th>
            <th>Ranked awards</th>
            <th>Points</th>
            <th>Thresholds</th>
          </tr>
        </thead>
        <tbody>
          {activity.zones.map((zone) => (
            <tr key={zone.slug}>
              <td>{zone.name}</td>
              <td>{zone.completedCount === null ? "Not recorded" : zone.completedCount}</td>
              <td>{zone.points === null ? "Not recorded" : zone.points}</td>
              <td>Unset</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="studio-cards">
        {activity.zones.map((zone) => (
          <article key={zone.slug}>
            <h2>{zone.name}</h2>
            <p>
              Ranked awards {zone.completedCount === null ? "not recorded" : zone.completedCount}.
              Points {zone.points === null ? "not recorded" : zone.points}. Thresholds unset.
            </p>
          </article>
        ))}
      </div>
      <h3>Achievement awards</h3>
      {awards.items.length === 0 ? (
        <p className="notice">No achievement award is stored for this player.</p>
      ) : (
        <>
          <table className="studio-table">
            <thead>
              <tr>
                <th>Definition</th>
                <th>Awarded</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {awards.items.map((award) => (
                <tr key={award.definitionId}>
                  <td>{award.definitionId}</td>
                  <td>{award.awardedAt}</td>
                  <td>{award.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="studio-cards">
            {awards.items.map((award) => (
              <article key={award.definitionId}>
                <h2>{award.definitionId}</h2>
                <p>
                  {award.awardedAt} · {award.source}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
      {awards.nextCursor !== null ? (
        <button type="button" onClick={() => onMore(awards.nextCursor ?? "")}>
          More awards
        </button>
      ) : null}
    </section>
  );
}

function ModerationSection({
  reports,
  appeals,
  onMoreReports,
  onMoreAppeals,
}: {
  reports: Page<Report>;
  appeals: Page<Appeal>;
  onMoreReports: (cursor: string) => void;
  onMoreAppeals: (cursor: string) => void;
}) {
  return (
    <section aria-labelledby="moderation-title">
      <h2 id="moderation-title">Reports and appeals</h2>
      <p>
        These rows are read-only. Report review stays on <a href="/moderation">Moderation</a>.
        Appeal resolution stays on <a href="/appeals">Appeals</a>.
      </p>
      {reports.items.length === 0 ? (
        <p className="notice">No report is stored for this player.</p>
      ) : null}
      {reports.items.length > 0 ? (
        <>
          <table className="studio-table">
            <thead>
              <tr>
                <th>Report</th>
                <th>Target</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {reports.items.map((report) => (
                <tr key={report.id}>
                  <td>{report.id}</td>
                  <td>{report.target}</td>
                  <td>{report.reason}</td>
                  <td>{report.status}</td>
                  <td>{report.submittedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="studio-cards">
            {reports.items.map((report) => (
              <article key={report.id}>
                <h2>{report.id}</h2>
                <p>
                  {report.target} · {report.reason} · {report.status} · {report.submittedAt}
                </p>
              </article>
            ))}
          </div>
        </>
      ) : null}
      {reports.nextCursor !== null ? (
        <button type="button" onClick={() => onMoreReports(reports.nextCursor ?? "")}>
          More reports
        </button>
      ) : null}
      {appeals.items.length === 0 ? (
        <p className="notice">No appeal is stored for this player.</p>
      ) : null}
      {appeals.items.length > 0 ? (
        <>
          <table className="studio-table">
            <thead>
              <tr>
                <th>Appeal</th>
                <th>Decision</th>
                <th>Status</th>
                <th>Submitted</th>
                <th>SLA due</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {appeals.items.map((appeal) => (
                <tr key={appeal.id}>
                  <td>{appeal.id}</td>
                  <td>{appeal.decisionId}</td>
                  <td>{appeal.status}</td>
                  <td>{appeal.submittedAt ?? "Unset"}</td>
                  <td>{appeal.slaDueAt ?? "Unset"}</td>
                  <td>Unset</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="studio-cards">
            {appeals.items.map((appeal) => (
              <article key={appeal.id}>
                <h2>{appeal.id}</h2>
                <p>
                  {appeal.decisionId} · {appeal.status} · outcome unset
                </p>
              </article>
            ))}
          </div>
        </>
      ) : null}
      {appeals.nextCursor !== null ? (
        <button type="button" onClick={() => onMoreAppeals(appeals.nextCursor ?? "")}>
          More appeals
        </button>
      ) : null}
    </section>
  );
}

function onOff(value: boolean): string {
  return value ? "on" : "off";
}

async function playersApi<T>(
  path: string,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(`/api/players${path}`, { cache: "no-store" });
    const body = (await response.json()) as { ok: true; data: T } | { ok: false; error: Failure };
    if (!response.ok || !body.ok) {
      return {
        ok: false,
        error: body.ok
          ? { code: "policy_unconfigured", message: "The player service is unavailable." }
          : body.error,
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The player service is unavailable." },
    };
  }
}
