import { AlertCircle, LoaderCircle, RefreshCw, Box } from 'lucide-react';

export function Brand() {
  return (
    <span className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
      <img width="34" height="34" src="/raven.svg" alt="" /> Raven
    </span>
  );
}
export function Loading() {
  return (
    <div className="center-state" role="status">
      <LoaderCircle className="animate-spin" /> Loading…
    </div>
  );
}
export function Failure({ error, retry }) {
  return (
    <div role="alert" className="issue">
      <AlertCircle />
      <span>{error.message}</span>
      {retry && (
        <button className="secondary" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}
export function Freshness({ query }) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-slate-500">
      <span>
        {query.isFetching
          ? 'Refreshing…'
          : (query.isStale ? 'Stale · ' : 'Updated ') +
            new Date(query.dataUpdatedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
      </span>
      <button
        className="icon-button"
        aria-label="Refresh"
        disabled={query.isFetching}
        onClick={() => query.refetch()}
      >
        <RefreshCw size={14} />
      </button>
    </div>
  );
}
export function AppIcon() {
  return (
    <span className="app-icon">
      <Box size={20} />
    </span>
  );
}
export function Badge({ value }) {
  return (
    <span className={'badge ' + value}>
      <span />
      {value}
    </span>
  );
}
