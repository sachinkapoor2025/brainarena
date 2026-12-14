"use client";

import { useId, type ReactNode } from "react";
import type { EnvironmentState } from "../../src/environment";
import type { DevelopmentFixture } from "../../src/fixtures";
import type { CapabilityLine, MapPreview } from "../../src/presentation";
import { moderationLines } from "../../src/presentation";
import { useFixture, usePreviewEnvironment } from "./admin-shell";
import { ModulePage } from "./module-page";

const productionClosed =
  "Production has no authenticated administrator. Development fixtures are unavailable.";

function unsignedReason(status: "none" | "rejected" | "closed", reason?: string): string {
  if (status === "closed") {
    return productionClosed;
  }
  if (status === "rejected") {
    return reason ?? "The development fixture was rejected.";
  }
  return "No development fixture is selected. No administrator is signed in.";
}

export function AccessDenied({ reason }: { reason: string }) {
  const titleId = useId();
  return (
    <section className="denied" role="alert" aria-labelledby={titleId}>
      <span className="status-kicker">Access restricted</span>
      <h2 id={titleId}>Access denied</h2>
      <p>{reason}</p>
    </section>
  );
}

function CapabilityList({ lines }: { lines: readonly CapabilityLine[] }) {
  return (
    <ul className="capabilities">
      {lines.map((item) => (
        <li key={item.id} data-capability={item.id} data-allowed={item.allowed ? "yes" : "no"}>
          <span>{item.label}</span>
          <strong>{item.allowed ? "Allowed" : "Denied"}</strong>
          <span>{item.code}</span>
          {item.allowed ? <span>The action is not available in this shell.</span> : null}
        </li>
      ))}
    </ul>
  );
}

function SelectedFixture({
  children,
}: {
  children: (fixture: DevelopmentFixture, environment: EnvironmentState) => ReactNode;
}) {
  const resolution = useFixture();
  const environment = usePreviewEnvironment();
  if (resolution.status !== "selected") {
    return (
      <AccessDenied
        reason={unsignedReason(
          resolution.status,
          resolution.status === "rejected" ? resolution.reason : undefined,
        )}
      />
    );
  }
  return (
    <>
      <p>
        Development fixture: {resolution.fixture.label}. This previews the role map and does not
        authenticate an administrator.
      </p>
      {children(resolution.fixture, environment)}
    </>
  );
}

function Preview<T>({
  result,
  children,
}: {
  result: MapPreview<T>;
  children: (value: T) => ReactNode;
}) {
  if (result.status === "closed") {
    return <AccessDenied reason={productionClosed} />;
  }
  return children(result.value);
}

export function ModerationQueue() {
  return (
    <ModulePage
      title="Moderation"
      crumb="Moderation / Reports"
      summary="Reports and cases are not loaded. Content Manager and Reviewer stay view-only."
    >
      <SelectedFixture>
        {(fixture, environment) => (
          <Preview result={moderationLines(fixture, environment)}>
            {(lines) => <CapabilityList lines={lines} />}
          </Preview>
        )}
      </SelectedFixture>
    </ModulePage>
  );
}
