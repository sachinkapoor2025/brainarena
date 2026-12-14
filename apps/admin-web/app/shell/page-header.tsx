export function PageHeader({
  crumb,
  title,
  summary,
}: {
  crumb: string;
  title: string;
  summary?: string;
}) {
  return (
    <header className="page-header">
      <div>
        <span className="page-crumb">{crumb}</span>
        <h1>{title}</h1>
        {summary === undefined ? null : <p className="summary">{summary}</p>}
      </div>
    </header>
  );
}
