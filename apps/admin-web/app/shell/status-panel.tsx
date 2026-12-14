type StatusState =
  "loading" | "empty" | "unconfigured" | "unavailable" | "restricted" | "invalid" | "success";

const kickers: Record<StatusState, string> = {
  loading: "Loading",
  empty: "No records",
  unconfigured: "Not configured",
  unavailable: "Unavailable",
  restricted: "Access restricted",
  invalid: "Not valid",
  success: "Completed",
};

export function StatusPanel({
  state,
  title,
  message,
}: {
  state: StatusState;
  title: string;
  message: string;
}) {
  const live = state === "unavailable" || state === "restricted" || state === "invalid";
  return (
    <section className="status-panel" data-state={state} role={live ? "alert" : "status"}>
      <span className="status-kicker">{kickers[state]}</span>
      <h2>{title}</h2>
      <p>{message}</p>
    </section>
  );
}
